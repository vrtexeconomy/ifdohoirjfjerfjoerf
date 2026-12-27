import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function cleanUrlsMiddleware(rootDir: string) {
  return (req: { url?: string; method?: string; headers?: Record<string, string | string[] | undefined> }, res: { writeHead: (code: number, headers: Record<string, string>) => void; end: () => void }, next: () => void) => {
    const rawUrl = req.url || "/";
    const qIdx = rawUrl.indexOf("?");
    const rawPath = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
    const search = qIdx === -1 ? "" : rawUrl.slice(qIdx);
    if (
      rawPath.startsWith("/@") ||
      rawPath.startsWith("/node_modules/") ||
      /(?:^|[?&])(?:html-proxy|import|raw|url|direct|inline|worker|t)(?:=|&|$)/.test(search) ||
      req.headers?.["sec-fetch-dest"] === "script"
    ) {
      next();
      return;
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(rawPath);
    } catch {
      next();
      return;
    }

    const method = (req.method || "GET").toUpperCase();
    const isSafeRedirect = method === "GET" || method === "HEAD";

    if (isSafeRedirect && (pathname === "/index.html" || pathname === "/home")) {
      res.writeHead(302, { Location: "/" + search });
      res.end();
      return;
    }
    if (isSafeRedirect && pathname === "/how-to-join") {
      res.writeHead(302, { Location: "/join" + search });
      res.end();
      return;
    }

    if (isSafeRedirect && pathname.endsWith(".html")) {
      const candidate = path.normalize(path.join(rootDir, pathname));
      if (candidate.startsWith(rootDir + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const clean = pathname.slice(0, -5) || "/";
        res.writeHead(302, { Location: clean + search });
        res.end();
        return;
      }
    }

    if (isSafeRedirect && pathname.length > 1 && pathname.endsWith("/")) {
      const noSlash = pathname.replace(/\/+$/, "") || "/";
      const htmlTarget = path.normalize(path.join(rootDir, noSlash + ".html"));
      if (htmlTarget.startsWith(rootDir + path.sep) && fs.existsSync(htmlTarget) && fs.statSync(htmlTarget).isFile()) {
        res.writeHead(302, { Location: noSlash + search });
        res.end();
        return;
      }
    }

    if (!path.extname(pathname) && pathname !== "/") {
      const htmlTarget = path.normalize(path.join(rootDir, pathname + ".html"));
      if (htmlTarget.startsWith(rootDir + path.sep) && fs.existsSync(htmlTarget) && fs.statSync(htmlTarget).isFile()) {
        req.url = pathname + ".html" + search;
      }
    }

    next();
  };
}

function cleanUrlsPlugin(): Plugin {
  return {
    name: "pgc-clean-urls",
    configureServer(server) {
      server.middlewares.use(cleanUrlsMiddleware(path.join(__dirname, "public")));
    },
    configurePreviewServer(server) {
      server.middlewares.use(cleanUrlsMiddleware(path.join(__dirname, "dist")));
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [cleanUrlsPlugin(), react(), tailwindcss(), viteSingleFile()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
