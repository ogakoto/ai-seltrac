import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import {
  resolveViteTmlDataMode,
  tmlNetworkJsonPath,
  trackSimRoot,
} from "../tml-track-sim/tmlDataMode.mjs";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const tmlSrc = path.resolve(rootDir, "../tml-track-sim/src");

export default defineConfig(({ command, mode }) => {
  const dataMode = resolveViteTmlDataMode(command, mode);
  const networkJson = tmlNetworkJsonPath(dataMode);

  return {
    base: "./",
    server: {
      host: "127.0.0.1",
      port: 5174,
      fs: {
        allow: [rootDir, trackSimRoot, path.join(trackSimRoot, ".local")],
      },
    },
    define: {
      "import.meta.env.VITE_TML_DATA": JSON.stringify(dataMode),
    },
    resolve: {
      alias: {
        "@tml": tmlSrc,
        "@tml-network-json": networkJson,
      },
    },
  };
});
