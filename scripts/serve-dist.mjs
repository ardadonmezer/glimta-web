// A static server for dist/ that applies public/_headers the way Cloudflare
// does, so the browser tests run under the real Content-Security-Policy.
// No dependencies; Node 20+.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { headersFor, parseHeaders } from "./headers.mjs";

const args = process.argv.slice(2);
const portIndex = args.indexOf("--port");
const PORT = portIndex >= 0 ? Number(args[portIndex + 1]) : 4173;
const ROOT = resolve(process.cwd(), "dist");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".woff2": "font/woff2",
};

const rules = parseHeaders(await readFile(join(ROOT, "_headers"), "utf8").catch(() => ""));

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  // As Workers static assets with html_handling "auto-trailing-slash" (the
  // default): /name.html redirects to /name, and /name serves name.html.
  if (path.endsWith(".html") && !path.endsWith("/index.html")) {
    res.writeHead(307, { location: path.slice(0, -".html".length) + url.search }).end();
    return;
  }
  if (path.endsWith("/")) path += "index.html";
  else if (!extname(path)) path += ".html";
  const file = normalize(join(ROOT, path));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) {
    res.writeHead(403).end();
    return;
  }
  let body;
  try {
    if (!(await stat(file)).isFile()) throw new Error("not a file");
    body = await readFile(file);
  } catch {
    // As Workers static assets with not_found_handling "404-page": the 404.html, status 404, the same headers.
    const page = await readFile(join(ROOT, "404.html")).catch(() => undefined);
    if (!page) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    res.writeHead(404, { "content-type": TYPES[".html"], ...headersFor(rules, path) }).end(page);
    return;
  }
  const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream", ...headersFor(rules, path) };
  res.writeHead(200, headers).end(body);
});
// Node closes an idle keep-alive socket after 5 s; a browser that reuses the
// pooled socket at that moment loses the request (seen as a WebKit page.goto
// that never got a response, D44). Keep idle sockets far longer than a test.
server.keepAliveTimeout = 120_000;
server.headersTimeout = 121_000;
server.listen(PORT, "127.0.0.1", () => {
  console.log(`serving ${ROOT} on http://127.0.0.1:${PORT}/`);
});
