const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const host = "127.0.0.1";
const port = Number(process.env.PORT ?? 5173);
const session = Date.now();
const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/style.css", ["style.css", "text/css"]],
  ["/models.js", ["models.js", "text/javascript"]],
  ["/asset/ocean-low-poly.png", ["asset/ocean-low-poly.png", "image/png"]],
  ["/world.js", ["world.js", "text/javascript"]],
  ["/game.js", ["game.js", "text/javascript"]]
]);

for (const name of [
  "_old_man.glb",
  "3d_flashlight_model__simple_and_functional.glb",
  "clown_fish_low_poly_animated.glb",
  "fish_-_low_poly_-_rigged_-_animated.glb",
  "low_poly_spear.glb",
  "low_poly_boat.glb",
  "plane.glb",
  "character.glb",
  "speargun.glb",
  "lowpoly_shark.glb",
  "lp_barrel_low_poly_cartoon_pack.glb",
  "scraps.glb",
  "scrab2.glb"
]) files.set("/asset/"+name, [path.join("asset",name),"model/gltf-binary"]);

for (const name of [
  "attacked.wav",
  "buying.wav",
  "diving-in-deep-water-1312.wav",
  "jump-into-the-water-1180.wav",
  "sea-waves-with-birds-loop-1185.wav",
  "seaplane.wav",
  "speargunshot.wav"
]) files.set("/audio/"+name, [path.join("audio",name),"audio/wav"]);

const watchedFiles = [...new Set([...files.values()].map(([name]) => name))];
const liveReload = `
let revision;
async function checkForChanges() {
  try {
    const response = await fetch("/_dev/revision", {cache:"no-store"});
    if (response.ok) {
      const next = await response.text();
      if (revision && revision !== next) { location.reload(); return; }
      revision = next;
    }
  } catch {}
  setTimeout(checkForChanges, 750);
}
checkForChanges();
`;

const server = http.createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  const route = request.url?.split("?")[0];
  const file = files.get(route);
  const isRevision = route === "/_dev/revision";
  const isReloadScript = route === "/_dev/reload.js";
  if (!file && !isRevision && !isReloadScript) {
    response.writeHead(404).end("Not found");
    return;
  }

  try {
    let type, body;
    if (isRevision) {
      type = "text/plain";
      const versions = await Promise.all(watchedFiles.map(async name => {
        try {
          const info = await fs.stat(path.join(__dirname, name));
          return info.mtimeMs + ":" + info.size;
        } catch (error) {
          if (error.code === "ENOENT") return "missing";
          throw error;
        }
      }));
      body = Buffer.from([session, ...versions].join("|"));
    } else if (isReloadScript) {
      type = "text/javascript";
      body = Buffer.from(liveReload);
    } else {
      const [name, contentType] = file;
      type = contentType;
      body = await fs.readFile(path.join(__dirname, name));
      if (name === "index.html") {
        body = Buffer.from(body.toString().replace("</body>", '<script src="/_dev/reload.js"></script>\n</body>'));
      }
    }
    response.writeHead(200, {
      "Content-Type": type+(type.startsWith("text/") ? "; charset=utf-8" : ""),
      "Content-Length": body.length,
      "Cache-Control": "no-store"
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error(error.message);
    response.writeHead(500).end("Could not read the game file");
  }
});

server.on("error", error => {
  console.error(error.code === "EADDRINUSE"
    ? `Port ${port} is already in use. Set PORT to another port and retry.`
    : error.message);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  console.log(`Below the Break is running at http://${host}:${server.address().port}`);
});
