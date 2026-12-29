/**
 * Build network (with tip-stub trim) and list every switch vs host controls.
 * Usage: npx tsx scripts/reeval_switch_controls.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";
import { normalizeNonMainlineToMainSense } from "../src/data/normalizeViaSense.ts";
import {
  buildTrackNetwork,
  controlNear,
} from "../src/network/trackNetwork.ts";

const text = readFileSync(
  new URL("../src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const { alignments, notes, reversed } = normalizeNonMainlineToMainSense(
  parseAlignmentCsv(text),
);
for (const n of notes) console.info(`[normalize] ${n}`);
console.info(`[normalize] reversed ${reversed.length} vias`);

const network = buildTrackNetwork(alignments, 2);

const rows = [];
let onCtrlN = 0;
let offCtrl = 0;

for (const sw of network.switches) {
  const host = network.tracks[sw.trackId];
  const hit = controlNear(host, sw.x, sw.y, 0.75);
  const viaTip = (() => {
    // find paired via from switch id / transfers
    const t = network.transfers.find(
      (x) => x.switchId === sw.id && x.toTrack !== sw.trackId,
    );
    if (!t) return null;
    const via = network.tracks[t.toTrack];
    if (!via) return null;
    const tip =
      Math.abs(t.toS - via.sMin) < Math.abs(t.toS - via.sMax)
        ? via.controlLocal[0]
        : via.controlLocal[via.controlLocal.length - 1];
    return tip
      ? { via: t.toTrack, type: tip.type, ch: tip.chainage }
      : { via: t.toTrack, type: "?", ch: t.toS };
  })();

  const onHost = !!(hit && hit.dist <= 0.75);
  const onCtrl = !!(sw.controlType && sw.controlTrackId);
  if (onCtrl) onCtrlN++;
  else offCtrl++;

  rows.push({
    id: sw.id,
    name: sw.name,
    host: sw.trackId,
    hostCh: sw.chainage,
    controlType: sw.controlType ?? null,
    controlTrackId: sw.controlTrackId ?? null,
    onHostControl: onHost,
    onControl: onCtrl,
    hostCtrlDistM: hit?.dist ?? null,
    viaTip,
  });
}

console.log("\n# Switches");
console.log(
  "id\thost\thost_ch\tctrl\tctrl_on\ton_ctrl\thost_ctrl_dist\tvia_tip",
);
for (const r of rows) {
  console.log(
    [
      r.id,
      r.host,
      r.hostCh.toFixed(2),
      r.controlType ?? "—",
      r.controlTrackId ?? "—",
      r.onControl ? "YES" : "NO",
      r.hostCtrlDistM != null ? r.hostCtrlDistM.toFixed(3) : "—",
      r.viaTip
        ? `${r.viaTip.via}:${r.viaTip.type}@${r.viaTip.ch.toFixed(2)}`
        : "—",
    ].join("\t"),
  );
}

const onHostN = rows.filter((r) => r.onHostControl).length;
const onViaN = rows.filter(
  (r) => r.onControl && r.controlTrackId && r.controlTrackId !== r.host,
).length;
console.log(
  `\n# total=${rows.length} onControl=${onCtrlN} (hostCtrl=${onHostN} viaTipCtrl=${onViaN}) offControl=${offCtrl} warnings=${network.warnings.length}`,
);
for (const w of network.warnings) console.warn(`[warn] ${w}`);

const outDir = fileURLToPath(new URL("../.local/", import.meta.url));
mkdirSync(outDir, { recursive: true });
const outPath = `${outDir}switch_controls.json`;
writeFileSync(
  outPath,
  JSON.stringify(
    {
      switches: rows,
      warnings: network.warnings,
      trackOrder: network.trackOrder,
    },
    null,
    2,
  ),
);
console.log(`# wrote ${outPath}`);
