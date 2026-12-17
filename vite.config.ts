import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { defineConfig, type Plugin } from "vite";

function walk(root: string, dir = root): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...walk(root, path));
    else files.push(relative(root, path).split("\\").join("/"));
  }
  return files;
}

function serviceWorker(): Plugin {
  return {
    name: "golf-service-worker",
    apply: "build",
    closeBundle() {
      const dir = join(process.cwd(), "dist");
      const assets = walk(dir)
        .filter((file) => file !== "sw.js")
        .map((file) => `./${file}`);
      const source = `/* Cache-first app shell. Paths stay relative to this script so a GitHub Pages subpath works. */
const CACHE = ${JSON.stringify(`golf-scorecard-${Date.now().toString(36)}`)};
const RELATIVE_ASSETS = ${JSON.stringify(assets)};

function resolve(path) {
  return new URL(path, self.location.href).href;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(RELATIVE_ASSETS.map(resolve))).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fromCache(request));
});

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const shellUrl = resolve("./index.html");
  if (request.mode === "navigate") {
    const shell = await cache.match(shellUrl);
    if (shell) return shell;
  }
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    if (request.mode === "navigate") {
      const shell = await cache.match(shellUrl);
      if (shell) return shell;
    }
    throw error;
  }
}
`;
      writeFileSync(join(dir, "sw.js"), source);
    },
  };
}

/**
 * Fontsource CSS lists a .woff fallback after each .woff2. Every browser this app supports
 * (iOS Safari 12+, current Chromium/Edge) reads woff2, so drop the fallback: half the font
 * bytes in dist/assets and in the service worker's offline precache.
 */
function woff2Only(): Plugin {
  return {
    name: "fontsource-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!/@fontsource[\\/].+\.css$/.test(id)) return null;
      return { code: code.replace(/,\s*url\([^)]*\.woff\)\s*format\(["']woff["']\)/g, ""), map: null };
    },
  };
}

function manifestMime(): Plugin {
  const attach = (server: { middlewares: { use: (fn: (req: { url?: string }, res: { setHeader: (k: string, v: string) => void }, next: () => void) => void) => void } }) => {
    server.middlewares.use((req, res, next) => {
      if (req.url?.split("?")[0].endsWith(".webmanifest")) {
        res.setHeader("Content-Type", "application/manifest+json");
      }
      next();
    });
  };
  return {
    name: "manifest-mime",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}

export default defineConfig({
  base: "./",
  plugins: [woff2Only(), serviceWorker(), manifestMime()],
  build: {
    assetsDir: "assets",
    rollupOptions: {
      output: {
        entryFileNames: "assets/app.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
