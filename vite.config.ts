import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const PROCESSED_DATA_DIR = path.resolve(__dirname, "data/processed");
const WEB_DATA_FILES = [
  "subdivision-manifest.json",
  "dem_heightmap_f32.bin",
  "subdivisions_meters.geojson",
  "parcels_meters.geojson",
  "addresses_meters.geojson",
  "streets_meters.geojson",
  "buildings_meters.geojson",
];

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
