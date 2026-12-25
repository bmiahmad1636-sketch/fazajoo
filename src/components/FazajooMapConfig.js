import { setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

// Vite fingerprints this module with the installed MapLibre version.
// The fallback path next to the main chunk does not exist in production.
setWorkerUrl(workerUrl);

// A self-contained style avoids the cross-origin Neshan light.json request.
// Raster tiles are requested directly; no Api-Key is attached to OSM requests.
export const FAZAJOO_MAP_STYLE = {
  version: 8,
  name: "Fazajoo OpenStreetMap",
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
      maxzoom: 19,
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};
