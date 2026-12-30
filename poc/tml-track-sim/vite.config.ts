import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import {
  resolveViteTmlDataMode,
  tmlNetworkJsonPath,
} from "./tmlDataMode.mjs";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ command, mode }) => {
  const dataMode = resolveViteTmlDataMode(command, mode);
  const networkJson = tmlNetworkJsonPath(dataMode);

  return {
    base: "./",
    server: {
      host: "127.0.0.1",
      port: 5173,
      fs: {
        allow: [rootDir, path.join(rootDir, ".local")],
      },
    },
    define: {
      "import.meta.env.VITE_TML_DATA": JSON.stringify(dataMode),
    },
    resolve: {
      alias: {
        "@tml-network-json": networkJson,
      },
    },
  };
});
