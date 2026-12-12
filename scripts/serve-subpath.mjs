import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const prefix = "/golf-scorecard";
const port = Number(process.env.PORT || 4173);
const host = "127.0.0.1";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
  ".ico": "image/png",
};

function safeFile(urlPath) {
  const rel = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.(\/|\\|$))+/, "");
  const full = join(dist, rel);
  if (full !== dist && !full.startsWith(dist + sep)) return null;
  return full;
}

function sendFile(res, file) {
  const type = types[extname(file)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
  createReadStream(file).pipe(res);
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${host}`);
  const path = url.pathname;

  if (path === prefix) {
    res.writeHead(302, { Location: `${prefix}/` });
    res.end();
    return;
  }

  if (path === "/favicon.ico") {
    sendFile(res, join(dist, "apple-touch-icon.png"));
    return;
  }

  if (path !== prefix && !path.startsWith(`${prefix}/`)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const rest = path.slice(prefix.length + 1);
  const file = safeFile(rest);
  if (!file || !existsSync(file)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  if (statSync(file).isDirectory()) {
    const index = join(file, "index.html");
    if (!existsSync(index)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    sendFile(res, index);
    return;
  }
  sendFile(res, file);
});

server.listen(port, host, () => {
  console.log(`Serving ${dist} at http://${host}:${port}${prefix}/`);
});
