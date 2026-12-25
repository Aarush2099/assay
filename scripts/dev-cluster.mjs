import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const ORIGINS = [
  { name: "buyer", port: 4100, dir: path.join(rootDir, "apps", "buyer") },
  { name: "vendor-a", port: 4101, dir: path.join(rootDir, "apps", "vendor-a") },
  { name: "vendor-b", port: 4102, dir: path.join(rootDir, "apps", "vendor-b") },
];

export function startCluster() {
  const servers = [];
  for (const svc of ORIGINS) {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", `http://localhost:${svc.port}`);
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
        });
        res.end();
        return;
      }

      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === "/") relPath = "/index.html";
      const filePath = path.resolve(svc.dir, "." + relPath);
      if (!filePath.startsWith(svc.dir)) {
        res.writeHead(403, { "Access-Control-Allow-Origin": "*" });
        res.end("Forbidden");
        return;
      }

      fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
          res.writeHead(404, { "Access-Control-Allow-Origin": "*" });
          res.end("Not Found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          "Content-Type": MIME[ext] || "application/octet-stream",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        });
        fs.createReadStream(filePath).pipe(res);
      });
    });

    server.listen(svc.port, "127.0.0.1", () => {
      console.log(`[${svc.name}] listening at http://localhost:${svc.port}/ -> ${svc.dir}`);
    });
    servers.push(server);
  }
  return servers;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("dev-cluster.mjs")) {
  const servers = startCluster();
  const shutdown = () => {
    for (const s of servers) s.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
