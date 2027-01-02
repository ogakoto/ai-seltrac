/**
 * Cascade-rebuild PHD_W3/4/6/7/8/9/10 VA from host tip elev.
 * Keep PVI R + elev; g1 = (zPVI - zTip)/(PVI - POB)*100; L=|R|A/100.
 * Leaves COMB_PHD_M2 + PHD_W5 sheet VA unchanged.
 * Run: npx tsx scripts/cascade_phd_w_va.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import {
  applyVerticalElevationToNetwork,
  profilesFromVerticalCsv,
} from "../src/data/applyVerticalElevation.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";
import { buildVerticalProfile } from "../src/geometry/verticalProfile.ts";
import { parseVerticalAlignmentCsv } from "../src/data/parseVerticalAlignmentCsv.ts";
import { aliasSphdVerticalToCombined } from "../src/data/combineSphdPhd.ts";
import { alignVerticalToHorizontalSense } from "../src/data/parseVerticalAlignmentCsv.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vaPath = join(root, "src/data/tml_vertical_alignment.csv");
const haPath = join(root, "src/data/tml_alignment.csv");

const haText = readFileSync(haPath, "utf8");
const vaText = readFileSync(vaPath, "utf8");
const prepared = prepareTmlAlignments(haText);

let net = buildTrackNetwork(prepared.alignments, 2);
net = applyVerticalElevationToNetwork(
  net,
  profilesFromVerticalCsv(vaText, {
    haAlignments: prepared.alignments,
    reversedNames: prepared.reversed,
  }),
  prepared.alignments,
);

const specs = {
  PHD_W8: {
    pvi: 1162.79,
    R: -2000,
    z: 12.3,
    g2: 0,
    pob: 1040.5427,
    poe: 2126.9802,
  },
  PHD_W10: {
    pvi: 1221.941,
    R: -4000,
    z: 12.3,
    g2: 0,
    pob: 1091.108,
    poe: 2013.7267,
  },
  PHD_W6: {
    pvi: 1164.198,
    R: -2000,
    z: 12.3,
    g2: 0,
    pob: 1077.4582,
    poe: 2002.0022,
  },
  PHD_W7: {
    pvi: 1163.265,
    R: -2000,
    z: 12.3,
    g2: 0,
    pob: 1112.4433,
    poe: 1968.05,
  },
  PHD_W9: {
    pvi: 1222.438,
    R: -4000,
    z: 12.3,
    g2: 0,
    pob: 1132.7968,
    poe: 1968.0319,
  },
  PHD_W4: {
    pvi: 1165.975,
    R: -2000,
    z: 12.3,
    g2: 0,
    pob: 1109.2177,
    poe: 2034.9909,
  },
  PHD_W3: {
    pvi: 1166.215,
    R: -2000,
    z: 12.3,
    g2: 0,
    pob: 1075.6725,
    poe: 1961.4235,
  },
};

const order = [
  "PHD_W8",
  "PHD_W10",
  "PHD_W6",
  "PHD_W7",
  "PHD_W9",
  "PHD_W4",
  "PHD_W3",
];

function startHost(branch) {
  const t = net.tracks[branch];
  const sTip = t.sMin;
  for (const tr of net.transfers) {
    if (tr.fromTrack === branch && Math.abs(tr.fromS - sTip) < 1) {
      return { host: tr.toTrack, hostS: tr.toS };
    }
    if (tr.toTrack === branch && Math.abs(tr.toS - sTip) < 1) {
      return { host: tr.fromTrack, hostS: tr.fromS };
    }
  }
  throw new Error(`no start tip for ${branch}`);
}

function rebuild(name, zPob) {
  const sp = specs[name];
  const g1 = ((sp.z - zPob) / (sp.pvi - sp.pob)) * 100;
  const L = (Math.abs(sp.R) * Math.abs(sp.g2 - g1)) / 100;
  const h = L / 2;
  const pvc = sp.pvi - h;
  const pvt = sp.pvi + h;
  const zpvc = sp.z - (g1 / 100) * h;
  const zpvt = sp.z + (sp.g2 / 100) * h;
  const r3 = (n) => Number(n.toFixed(3));
  const r4 = (n) => Number(n.toFixed(4));
  return {
    g1,
    L,
    rows: [
      `,${name},POB,,${sp.pob},,,,${r3(zPob)},${r4(g1)},,,`,
      `,${name},PVC,,${r4(pvc)},,,,${r3(zpvc)},${r4(g1)},,,`,
      `,${name},PVI,,${sp.pvi},,,,${r3(sp.z)},,,,${sp.R}`,
      `,${name},PVT,,${r4(pvt)},,,,${r3(zpvt)},${sp.g2},,,`,
      `,${name},POE,,${sp.poe},,,,${r3(zpvt)},${sp.g2},,,`,
    ],
    sheetPoints: [
      { type: "POB", chainage: sp.pob, elevation: zPob, gradePercent: g1 },
      { type: "PVC", chainage: pvc, elevation: zpvc, gradePercent: g1 },
      { type: "PVI", chainage: sp.pvi, elevation: sp.z, radius: sp.R },
      { type: "PVT", chainage: pvt, elevation: zpvt, gradePercent: sp.g2 },
      { type: "POE", chainage: sp.poe, elevation: zpvt, gradePercent: sp.g2 },
    ],
  };
}

// Seed host elev from current network; replace as we cascade
const hostElev = (host, s) => net.tracks[host].poseAt(s).z;
const rebuiltProfiles = new Map();

const allRows = [];
for (const name of order) {
  const tip = startHost(name);
  let zTip = hostElev(tip.host, tip.hostS);
  if (rebuiltProfiles.has(tip.host)) {
    zTip = rebuiltProfiles.get(tip.host).elevAt(tip.hostS);
  }
  const r = rebuild(name, zTip);
  rebuiltProfiles.set(
    name,
    buildVerticalProfile({ name, points: [], sheetPoints: r.sheetPoints }),
  );
  allRows.push(...r.rows);
  console.log(
    `${name}: ${tip.host}@${tip.hostS.toFixed(2)} z=${zTip.toFixed(4)} → g1=${r.g1.toFixed(4)}% L=${r.L.toFixed(3)}`,
  );
}

// Replace blocks in CSV
let text = vaText;
for (const name of order) {
  const re = new RegExp(`^,?${name},.*$\\r?\\n?`, "gm");
  text = text.replace(re, "");
}
if (!text.endsWith("\n")) text += "\n";
text += allRows.join("\n") + "\n";
writeFileSync(vaPath, text);
console.log("wrote", allRows.length, "cascaded VA rows");
