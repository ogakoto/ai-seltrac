/** Emit non-proprietary stub JSON for module resolution / public builds. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStubTrackNetwork } from "../src/data/stubNetwork.ts";
import { serializeTrackNetwork } from "../src/network/serializeNetwork.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "src/data/generated");
const outPath = path.join(outDir, "network.public.json");
mkdirSync(outDir, { recursive: true });
const payload = serializeTrackNetwork(createStubTrackNetwork(), 5);
writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`);
console.info(`[emit] ${outPath}`);
