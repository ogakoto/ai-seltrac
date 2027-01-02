import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const p = prepareTmlAlignments(
  readFileSync(new URL("../src/data/tml_alignment.csv", import.meta.url), "utf8"),
);
const a = p.alignments.find((x) => x.name === "CIO_POCKET_TRACK");
console.log(
  "reversed notes:",
  p.notes.filter((n) => /CIO/i.test(n)),
  "reversed list has CIO?",
  (p.reversed ?? []).includes?.("CIO_POCKET_TRACK"),
);
console.log("sheet:");
for (const pt of a.points) {
  console.log(`  ${pt.type}@${Number(pt.chainage).toFixed(6)}`);
}
const net = buildTrackNetwork(p.alignments, 2);
const t = net.tracks.CIO_POCKET_TRACK;
console.log("net span", t.sMin, "→", t.sMax);
console.log(
  "joins",
  net.transfers
    .filter(
      (tr) =>
        tr.fromTrack === "CIO_POCKET_TRACK" ||
        tr.toTrack === "CIO_POCKET_TRACK",
    )
    .map((tr) => `${tr.fromTrack}@${tr.fromS.toFixed(2)}→${tr.toTrack}@${tr.toS.toFixed(2)}`),
);
