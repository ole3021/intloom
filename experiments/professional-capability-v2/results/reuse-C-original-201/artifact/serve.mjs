import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

// Only the browser-facing desk files are served.
const assets = new Map([
  ["/index.html", "text/html"],
  ["/styles.css", "text/css"],
  ["/app.js", "text/javascript"],
  ["/form-validation.js", "text/javascript"],
  ["/desk.js", "text/javascript"]
]);
export async function serveAsset(request, response) {
  if (!["HEAD", "GET"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const path = request.url.split("?")[0];
  const asset = path === "/" ? "/index.html" : path;
  if (!assets.has(asset)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const file = await readFile(new URL("." + asset, import.meta.url));
    response.writeHead(200, { "Content-Type": assets.get(asset) + "; charset=utf-8" });
    response.end(request.method === "HEAD" ? undefined : file);
  } catch {
    response.writeHead(500).end("The desk file could not be read.");
  }
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8000);
  const server = createServer(serveAsset);
  server.on("error", error => {
    console.error("Field Notes could not open its local server.", error.message);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log("Field Notes is open at http://127.0.0.1:" + server.address().port + "/");
  });
}
