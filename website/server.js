// Render production server (`node server.js` or `node server.ts`).
// Serves the built site from ./dist (building first if needed) and handles
// `POST /api/hat-placement` using `process.env.GEMINI_API_KEY`.
import http from "node:http";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "dist");
const PORT = Number(process.env.PORT) || 3000;

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  console.log("dist/ not found - running `npm run build`...");
  execSync("npm install --include=dev && npm run build", {
    cwd: __dirname,
    stdio: "inherit",
  });
}

const placementCache = new Map();

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function isBlockedHost(hostname) {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const [a, b] = host.split(".").map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  } else if (ipVer === 6) {
    if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
      return true;
    }
  }
  return false;
}

function clientError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function getAiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function fetchImageAsBase64(imageUrl) {
  let parsed;
  try {
    parsed = new URL(imageUrl);
  } catch {
    throw clientError("Invalid image URL.", 400);
  }
  if (parsed.protocol !== "https:" || isBlockedHost(parsed.hostname)) {
    throw clientError("Only public HTTPS image URLs are supported.", 400);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetch(parsed.href, {
      signal: controller.signal,
      redirect: "follow",
      headers: { Accept: "image/*" },
    });
    if (!resp.ok) {
      throw clientError(`Failed to fetch image (${resp.status}).`, 400);
    }
    const contentType = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!contentType.startsWith("image/") || contentType === "image/svg+xml") {
      throw clientError("Unsupported image content type.", 400);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 5 * 1024 * 1024) {
      throw clientError("Image is empty or exceeds 5 MB.", 400);
    }
    return { mimeType: contentType, data: buf.toString("base64") };
  } finally {
    clearTimeout(timeout);
  }
}

async function analyzeHeadPlacement(imageUrl) {
  const cached = placementCache.get(imageUrl);
  if (cached) return cached;

  const ai = getAiClient();
  if (!ai) {
    throw clientError("GEMINI_API_KEY is not set in server environment variables.", 503);
  }

  const { mimeType, data } = await fetchImageAsBase64(imageUrl);
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: {
      parts: [
        { inlineData: { mimeType, data } },
        {
          text:
            "Inspect this portrait or avatar image to place a small festive Santa hat just above the top of the person's hair (never covering their face or eyes). " +
            "Return normalized image coordinates from 0 to 1000 (where x=0 is left, x=1000 is right, y=0 is top, y=1000 is bottom): " +
            "1) hasPerson: true if there is a visible human/character head or face, false if it is purely an emblem/logo/object/text. " +
            "2) headCenterX: horizontal center (0..1000) of the crown/top of the head. " +
            "3) hairTopY: vertical position (0..1000) of the very top edge of the person's hair or scalp (NOT their forehead or eyes). " +
            "4) headWidth: horizontal width (0..1000) of the person's head/hair at crown/temple height. " +
            "5) tiltDeg: natural head tilt angle in degrees (-25 to 25, negative tilts left, positive tilts right).",
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hasPerson: { type: Type.BOOLEAN },
          headCenterX: { type: Type.NUMBER },
          hairTopY: { type: Type.NUMBER },
          headWidth: { type: Type.NUMBER },
          tiltDeg: { type: Type.NUMBER },
        },
        required: ["hasPerson", "headCenterX", "hairTopY", "headWidth", "tiltDeg"],
      },
    },
  });

  const rawText = (response.text ?? "").trim();
  if (!rawText) {
    throw new Error("Empty response from Gemini API.");
  }
  const parsed = JSON.parse(rawText);
  const result = {
    hasPerson: Boolean(parsed.hasPerson),
    headCenterX: clamp(Number(parsed.headCenterX ?? 500) / 1000, 0.08, 0.92),
    hairTopY: clamp(Number(parsed.hairTopY ?? 150) / 1000, 0.0, 0.85),
    headWidth: clamp(Number(parsed.headWidth ?? 420) / 1000, 0.16, 0.92),
    tiltDeg: clamp(Number(parsed.tiltDeg ?? -6), -25, 25),
  };

  if (placementCache.size > 200) {
    const firstKey = placementCache.keys().next().value;
    if (firstKey) placementCache.delete(firstKey);
  }
  placementCache.set(imageUrl, result);
  return result;
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(clientError("Request body too large.", 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(clientError("Invalid JSON body.", 400));
      }
    });
    req.on("error", reject);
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
  if (filePath !== DIST && !filePath.startsWith(DIST + path.sep)) return null;
  const candidates = [filePath, filePath + ".html"];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

http
  .createServer(async (req, res) => {
    try {
      const rawUrl = req.url || "/";
      const qIdx = rawUrl.indexOf("?");
      const rawPath = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
      const search = qIdx === -1 ? "" : rawUrl.slice(qIdx);
      const pathname = decodeURIComponent(rawPath);

      if (pathname === "/api/hat-placement" && req.method === "POST") {
        try {
          const body = await readJsonBody(req);
          const imageUrl = typeof body?.imageUrl === "string" ? body.imageUrl.trim() : "";
          if (!imageUrl) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ error: "imageUrl is required." }));
            return;
          }
          const placement = await analyzeHeadPlacement(imageUrl);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify(placement));
        } catch (err) {
          const status = typeof err?.status === "number" ? err.status : 502;
          console.warn("Hat placement AI error:", err?.message || err);
          res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: err?.message || "Failed to analyze portrait image." }));
        }
        return;
      }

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
