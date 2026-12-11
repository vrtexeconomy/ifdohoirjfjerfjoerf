import express, { type Request, type Response } from "express";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "dist");
const PORT = Number(process.env.PORT) || 3000;
const IS_DEV = process.env.PGC_DEV === "1" || process.env.NODE_ENV === "development";
const IS_PROD =
  process.env.NODE_ENV === "production" ||
  (!IS_DEV && fs.existsSync(path.join(DIST, "index.html")));

interface HatPlacement {
  hasPerson: boolean;
  headCenterX: number;
  hairTopY: number;
  headWidth: number;
  tiltDeg: number;
}

const placementCache = new Map<string, HatPlacement>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isBlockedHost(hostname: string): boolean {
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
    const parts = host.split(".").map(Number);
    const [a, b] = parts;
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

function getAiClient(): GoogleGenAI | null {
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

function clientError(message: string, status = 400): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

async function fetchImageAsBase64(imageUrl: string): Promise<{ mimeType: string; data: string }> {
  let parsed: URL;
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

async function analyzeHeadPlacement(imageUrl: string): Promise<HatPlacement> {
  const cached = placementCache.get(imageUrl);
  if (cached) return cached;

  const ai = getAiClient();
  if (!ai) {
    const err = new Error("GEMINI_API_KEY is not set in server environment variables.") as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const { mimeType, data } = await fetchImageAsBase64(imageUrl);

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data,
          },
        },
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
          hasPerson: {
            type: Type.BOOLEAN,
            description: "True if a human or character head is visible in the image.",
          },
          headCenterX: {
            type: Type.NUMBER,
            description: "Normalized 0..1000 horizontal center of the head crown.",
          },
          hairTopY: {
            type: Type.NUMBER,
            description: "Normalized 0..1000 vertical top edge of the hair or top of the head.",
          },
          headWidth: {
            type: Type.NUMBER,
            description: "Normalized 0..1000 width of the head/hair.",
          },
          tiltDeg: {
            type: Type.NUMBER,
            description: "Head tilt in degrees from -25 to 25.",
          },
        },
        required: ["hasPerson", "headCenterX", "hairTopY", "headWidth", "tiltDeg"],
      },
    },
  });

  const rawText = (response.text ?? "").trim();
  if (!rawText) {
    throw new Error("Empty response from Gemini API.");
  }
  const parsed = JSON.parse(rawText) as Partial<HatPlacement>;

  const result: HatPlacement = {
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

const MIME_TYPES: Record<string, string> = {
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

function resolveDistFile(urlPath: string): string | null {
  let pathname = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  if (pathname.endsWith("/")) pathname += "index.html";
  const filePath = path.normalize(path.join(DIST, pathname));
  if (filePath !== DIST && !filePath.startsWith(DIST + path.sep)) return null;
  for (const candidate of [filePath, filePath + ".html"]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "64kb" }));

  app.post("/api/hat-placement", async (req: Request, res: Response) => {
    const imageUrl = typeof req.body?.imageUrl === "string" ? req.body.imageUrl.trim() : "";
    if (!imageUrl) {
      res.status(400).json({ error: "imageUrl is required." });
      return;
    }
    try {
      const placement = await analyzeHeadPlacement(imageUrl);
      res.json(placement);
    } catch (err) {
      const e = err as Error & { status?: number };
      const status = typeof e.status === "number" ? e.status : 502;
      console.warn("Hat placement AI error:", e.message);
      res.status(status).json({ error: e.message || "Failed to analyze portrait image." });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: __dirname,
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    if (!fs.existsSync(path.join(DIST, "index.html"))) {
      throw new Error("dist/ not found. Run `npm run build` before starting in production.");
    }

    app.use((req, res) => {
      const rawUrl = req.url || "/";
      const qIdx = rawUrl.indexOf("?");
      const rawPath = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
      const search = qIdx === -1 ? "" : rawUrl.slice(qIdx);
      const pathname = decodeURIComponent(rawPath);

      if (pathname === "/index.html" || pathname === "/home") {
        res.redirect(301, "/" + search);
        return;
      }
      if (pathname === "/how-to-join") {
        res.redirect(301, "/join" + search);
        return;
      }
      if (pathname.endsWith(".html")) {
        const target = path.normalize(path.join(DIST, pathname));
        if (target.startsWith(DIST + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) {
          const clean = pathname.slice(0, -5) || "/";
          res.redirect(301, clean + search);
          return;
        }
      }
      if (pathname.length > 1 && pathname.endsWith("/")) {
        const noSlash = pathname.replace(/\/+$/, "") || "/";
        const htmlTarget = path.normalize(path.join(DIST, noSlash + ".html"));
        if (htmlTarget.startsWith(DIST + path.sep) && fs.existsSync(htmlTarget) && fs.statSync(htmlTarget).isFile()) {
          res.redirect(301, noSlash + search);
          return;
        }
      }

      const file = resolveDistFile(rawUrl);
      if (!file) {
        res.status(404).type("text/html; charset=utf-8").send(fs.readFileSync(path.join(DIST, "index.html")));
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
      res.setHeader("Cache-Control", ext === ".html" ? "no-cache" : "public, max-age=3600");
      fs.createReadStream(file).pipe(res);
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
