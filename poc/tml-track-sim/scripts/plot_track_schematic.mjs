/**
 * Export plan-view track schematics from the live prepared network.
 *
 *   npx tsx scripts/plot_track_schematic.mjs
 *
 * Writes:
 *   .local/track_schematic.svg          — full network
 *   .local/track_schematic_tmc.svg      — Tai Wai Depot focus
 *   .local/track_schematic_paths.json   — downsampled polylines (+ meta)
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareTmlAlignments } from "../src/data/prepareTmlAlignments.ts";
import { buildTrackNetwork } from "../src/network/trackNetwork.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const outDir = join(root, ".local");
mkdirSync(outDir, { recursive: true });

const STEP_M = 20; // downsample along samples by path distance

function familyOf(name) {
  if (name === "TML_Up") return "TML_Up";
  if (name === "TML_Down") return "TML_Down";
  if (name.startsWith("TMC_")) return "TMC";
  if (
    name.startsWith("PHD_") ||
    name.startsWith("SPHD_") ||
    name.startsWith("COMB_PHD_") ||
    name.startsWith("XPHD")
  ) {
    return "PHD";
  }
  if (name.startsWith("HHS_")) return "HHS";
  if (name.startsWith("AUS_")) return "AUS";
  return "Other";
}

const FAMILY_STROKE = {
  TML_Up: "#c45c26",
  TML_Down: "#1f6f8b",
  TMC: "#2f9e44",
  PHD: "#9c36b5",
  HHS: "#e67700",
  AUS: "#0b7285",
  Other: "#868e96",
};

function downsample(samples, stepM) {
  if (!samples.length) return [];
  const out = [{ x: samples[0].x, y: samples[0].y }];
  let acc = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    acc += Math.hypot(b.x - a.x, b.y - a.y);
    if (acc >= stepM || i === samples.length - 1) {
      out.push({ x: b.x, y: b.y });
      acc = 0;
    }
  }
  return out;
}

function bboxOf(polylines) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const pl of polylines) {
    for (const p of pl.pts) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY };
}

function pathD(pts) {
  if (!pts.length) return "";
  let d = `M${pts[0].x.toFixed(2)} ${(-pts[0].y).toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    d += `L${pts[i].x.toFixed(2)} ${(-pts[i].y).toFixed(2)}`;
  }
  return d;
}

function renderSvg(polylines, switches, opts) {
  const { title, pad = 80, strokeScale = 1 } = opts;
  const bb = bboxOf(polylines);
  const w = bb.maxX - bb.minX;
  const h = bb.maxY - bb.minY;
  const vbX = bb.minX - pad;
  const vbY = -(bb.maxY + pad);
  const vbW = w + pad * 2;
  const vbH = h + pad * 2;

  const byFam = new Map();
  for (const pl of polylines) {
    const list = byFam.get(pl.family) ?? [];
    list.push(pl);
    byFam.set(pl.family, list);
  }

  const layers = [];
  for (const fam of [
    "Other",
    "AUS",
    "HHS",
    "PHD",
    "TMC",
    "TML_Down",
    "TML_Up",
  ]) {
    const list = byFam.get(fam);
    if (!list?.length) continue;
    const stroke = FAMILY_STROKE[fam];
    const sw =
      fam === "TML_Up" || fam === "TML_Down"
        ? 3.2 * strokeScale
        : 1.6 * strokeScale;
    layers.push(`  <g id="${fam}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const pl of list) {
      layers.push(
        `    <path id="${escapeXml(pl.name)}" d="${pathD(pl.pts)}"><title>${escapeXml(pl.name)}</title></path>`,
      );
    }
    layers.push("  </g>");
  }

  const swDots = switches
    .map(
      (s) =>
        `  <circle cx="${s.x.toFixed(2)}" cy="${(-s.y).toFixed(2)}" r="${2.2 * strokeScale}" fill="#212529" fill-opacity="0.55"><title>${escapeXml(s.id)}</title></circle>`,
    )
    .join("\n");

  const legend = Object.entries(FAMILY_STROKE)
    .filter(([k]) => byFam.has(k))
    .map(
      ([k, c], i) =>
        `  <g transform="translate(${vbX + 12}, ${vbY + 18 + i * 16})">
    <line x1="0" y1="0" x2="28" y2="0" stroke="${c}" stroke-width="3"/>
    <text x="34" y="4" font-family="Segoe UI, system-ui, sans-serif" font-size="11" fill="#343a40">${escapeXml(k)}</text>
  </g>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}" width="1600" height="${Math.max(400, Math.round((1600 * vbH) / vbW))}">
  <title>${escapeXml(title)}</title>
  <desc>Plan schematic from prepared TML alignments (local XY; north up). Source: tml_alignment.csv via prepareTmlAlignments + buildTrackNetwork.</desc>
  <rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="#f8f9fa"/>
${layers.join("\n")}
  <g id="switches">
${swDots}
  </g>
${legend}
  <text x="${vbX + 12}" y="${vbY + vbH - 12}" font-family="Segoe UI, system-ui, sans-serif" font-size="11" fill="#868e96">${escapeXml(title)} · north up · downsample ${STEP_M}m</text>
</svg>
`;
}

function escapeXml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function inBox(pts, box) {
  return pts.some(
    (p) =>
      p.x >= box.minX &&
      p.x <= box.maxX &&
      p.y >= box.minY &&
      p.y <= box.maxY,
  );
}

const text = readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8");
const prepared = prepareTmlAlignments(text);
const network = buildTrackNetwork(prepared.alignments, 2);

const polylines = [];
for (const name of network.trackOrder) {
  const model = network.tracks[name];
  if (!model) continue;
  const pts = downsample(model.samples, STEP_M);
  if (pts.length < 2) continue;
  polylines.push({ name, family: familyOf(name), pts });
}

const switches = network.switches.map((s) => ({
  id: s.id,
  x: s.x,
  y: s.y,
}));

const fullSvg = renderSvg(polylines, switches, {
  title: "TML track schematic (full network)",
  pad: 120,
  strokeScale: 1,
});
writeFileSync(join(outDir, "track_schematic.svg"), fullSvg);

// Tai Wai Depot focus: bbox of TMC tracks + margin
const tmcPl = polylines.filter((p) => p.family === "TMC");
const tmcBb = bboxOf(tmcPl);
const margin = 80;
const tmcBox = {
  minX: tmcBb.minX - margin,
  minY: tmcBb.minY - margin,
  maxX: tmcBb.maxX + margin,
  maxY: tmcBb.maxY + margin,
};
const tmcFocus = polylines
  .filter((p) => inBox(p.pts, tmcBox))
  .map((p) => ({
    ...p,
    pts: p.pts.filter(
      (q) =>
        q.x >= tmcBox.minX - 20 &&
        q.x <= tmcBox.maxX + 20 &&
        q.y >= tmcBox.minY - 20 &&
        q.y <= tmcBox.maxY + 20,
    ),
  }))
  .filter((p) => p.pts.length >= 2);
const tmcSw = switches.filter(
  (s) =>
    s.x >= tmcBox.minX &&
    s.x <= tmcBox.maxX &&
    s.y >= tmcBox.minY &&
    s.y <= tmcBox.maxY,
);
const tmcSvg = renderSvg(tmcFocus, tmcSw, {
  title: "TML track schematic — Tai Wai Depot (TMC)",
  pad: 40,
  strokeScale: 0.55,
});
writeFileSync(join(outDir, "track_schematic_tmc.svg"), tmcSvg);

// Compact JSON for canvas (quantize to 0.1 m)
const compact = {
  generatedAt: new Date().toISOString(),
  stepM: STEP_M,
  tracks: network.trackOrder.length,
  switches: network.switches.length,
  tipJoins: network.transfers.filter((t) => t.kind !== "xover" || true).length,
  families: Object.fromEntries(
    [...new Set(polylines.map((p) => p.family))].map((f) => [
      f,
      polylines.filter((p) => p.family === f).length,
    ]),
  ),
  polylines: polylines.map((p) => ({
    n: p.name,
    f: p.family,
    d: p.pts.map((q) => [+q.x.toFixed(1), +q.y.toFixed(1)]),
  })),
  switches: switches.map((s) => [s.id, +s.x.toFixed(1), +s.y.toFixed(1)]),
};
writeFileSync(
  join(outDir, "track_schematic_paths.json"),
  JSON.stringify(compact),
);

const pts = polylines.reduce((n, p) => n + p.pts.length, 0);
console.log(
  JSON.stringify(
    {
      tracks: polylines.length,
      points: pts,
      switches: switches.length,
      fullSvg: join(outDir, "track_schematic.svg"),
      tmcSvg: join(outDir, "track_schematic_tmc.svg"),
      json: join(outDir, "track_schematic_paths.json"),
      jsonBytes: Buffer.byteLength(JSON.stringify(compact)),
    },
    null,
    2,
  ),
);

// Refresh interactive canvas beside chat (optional companion).
try {
  await import("./emit_schematic_canvas.mjs");
} catch (e) {
  console.warn("canvas emit skipped:", e?.message ?? e);
}
