import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const PROCESSED_DATA_DIR = path.resolve(__dirname, "data/processed");
const ELEVATIONS_DIR = path.resolve(__dirname, "elevations");
const WEB_DATA_FILES = [
  "subdivision-manifest.json",
  "dem_heightmap_f32.bin",
  "canopy.json",
  "subdivisions_meters.geojson",
  "parcels_meters.geojson",
  "addresses_meters.geojson",
  "streets_meters.geojson",
  "buildings_meters.geojson",
  "ownership_history.json",
];

interface ElevationManifestEntry {
  file: string;
  streetNumber: string;
  direction: string;
}

function buildElevationsManifest(): ElevationManifestEntry[] {
  if (!fs.existsSync(ELEVATIONS_DIR)) return [];
  const entries: ElevationManifestEntry[] = [];
  for (const file of fs.readdirSync(ELEVATIONS_DIR).sort()) {
    const match = file.match(/^(\d+)_([a-z]+)\.(jpe?g|png|webp)$/i);
    if (!match) continue;
    entries.push({
      file,
      streetNumber: match[1],
      direction: match[2].toLowerCase(),
    });
  }
  return entries;
}

function contentTypeForImage(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

function augustaWoodsDataPlugin(): Plugin {
  return {
    name: "augusta-woods-processed-data",
    configureServer(server) {
      server.middlewares.use("/data", (req, res, next) => {
        const cleanName = path.basename((req.url ?? "").split("?")[0]);
        if (!WEB_DATA_FILES.includes(cleanName)) {
          next();
          return;
        }
        const filePath = path.join(PROCESSED_DATA_DIR, cleanName);
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.end(`Missing processed artifact: ${cleanName}`);
          return;
        }
        if (cleanName.endsWith(".bin")) {
          res.setHeader("Content-Type", "application/octet-stream");
        } else {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
        }
        fs.createReadStream(filePath).pipe(res);
      });

      server.middlewares.use("/elevations", (req, res, next) => {
        const cleanName = path.basename((req.url ?? "").split("?")[0]);
        if (cleanName === "manifest.json") {
          const manifest = buildElevationsManifest();
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ entries: manifest }));
          return;
        }
        if (!/^[\w.-]+\.(jpe?g|png|webp)$/i.test(cleanName)) {
          next();
          return;
        }
        const filePath = path.join(ELEVATIONS_DIR, cleanName);
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.end(`Missing elevation asset: ${cleanName}`);
          return;
        }
        res.setHeader("Content-Type", contentTypeForImage(cleanName));
        fs.createReadStream(filePath).pipe(res);
      });
    },
    closeBundle() {
      const distDataDir = path.resolve(__dirname, "dist/data");
      fs.mkdirSync(distDataDir, { recursive: true });
      for (const fileName of WEB_DATA_FILES) {
        const src = path.join(PROCESSED_DATA_DIR, fileName);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(distDataDir, fileName));
        }
      }

      const distElevDir = path.resolve(__dirname, "dist/elevations");
      fs.mkdirSync(distElevDir, { recursive: true });
      const manifest = buildElevationsManifest();
      fs.writeFileSync(
        path.join(distElevDir, "manifest.json"),
        JSON.stringify({ entries: manifest }, null, 2)
      );
      for (const entry of manifest) {
        const src = path.join(ELEVATIONS_DIR, entry.file);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(distElevDir, entry.file));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [augustaWoodsDataPlugin()],
  optimizeDeps: {
    exclude: ["three"],
  },
  build: {
    target: "es2022",
    sourcemap: true,
  },
});
