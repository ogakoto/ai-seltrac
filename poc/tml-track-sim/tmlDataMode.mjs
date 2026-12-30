import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const trackSimRoot = path.dirname(fileURLToPath(import.meta.url));

/**
 * Resolve VITE_TML_DATA for Vite.
 * - development → live (CSV) unless overridden
 * - build (default) → prebuilt
 * - build --mode public → stub
 */
export function resolveViteTmlDataMode(command, mode, env = process.env) {
  if (env.VITE_TML_DATA) return env.VITE_TML_DATA;
  if (mode === "public") return "stub";
  if (command === "build") return "prebuilt";
  if (mode === "prebuilt") return "prebuilt";
  if (mode === "stub") return "stub";
  return "live";
}

export function tmlNetworkJsonPath(dataMode) {
  const prebuilt = path.join(trackSimRoot, ".local/tml_network.json");
  const pub = path.join(trackSimRoot, "src/data/generated/network.public.json");
  if (dataMode === "prebuilt") {
    if (!fs.existsSync(prebuilt)) {
      throw new Error(
        `Missing ${prebuilt}. Run: npm run prebuild (in poc/tml-track-sim)`,
      );
    }
    return prebuilt;
  }
  return pub;
}

export { trackSimRoot };
