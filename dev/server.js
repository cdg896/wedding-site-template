// Local test server: `MOCK_NOTION=1 node dev/server.js`, then open http://localhost:3000
const http = require("http");
const fs = require("fs");
const path = require("path");

process.env.NODE_ENV = "development";
process.env.SITE_PASSWORD = process.env.SITE_PASSWORD || "manta";
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin-dev";
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "local-dev-secret-local-dev-secret-123";

const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".webp": "image/webp", ".txt": "text/plain", ".css": "text/css" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    const file = path.join(root, "api", url.pathname.slice(5) + ".js");
    if (!fs.existsSync(file)) { res.statusCode = 404; return res.end("no route"); }
    return require(file)(req, res);
  }
  const p = path.join(root, "public", url.pathname === "/" ? "index.html" : url.pathname);
  if (!p.startsWith(path.join(root, "public")) || !fs.existsSync(p)) { res.statusCode = 404; return res.end("not found"); }
  res.setHeader("Content-Type", types[path.extname(p)] || "application/octet-stream");
  fs.createReadStream(p).pipe(res);
}).listen(process.env.PORT || 3000, () => console.log("http://localhost:" + (process.env.PORT || 3000)));
