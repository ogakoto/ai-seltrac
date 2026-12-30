/**
 * Non-geographic (ops / signalling-style) track schematic.
 * Equal station spacing; Up/Down as parallel lanes; scissors as diagonals.
 *
 *   npx tsx scripts/plot_ops_schematic.mjs
 *
 * Writes: .local/track_ops_schematic.svg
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

/** Passenger nodes along TML (WKS→TUM), schematic order ≈ chainage. */
const STATIONS = [
  { code: "WKS", name: "Wu Kai Sha", ch: 81650 },
  { code: "MOS", name: "Ma On Shan", ch: 82800, inferred: true },
  { code: "HEO", name: "Heng On", ch: 84170 },
  { code: "TSH", name: "Tai Shui Hang", ch: 85500, inferred: true },
  { code: "SHM", name: "Shek Mun", ch: 86800, inferred: true },
  { code: "CIO", name: "City One", ch: 88200 },
  { code: "STW", name: "Sha Tin Wai", ch: 89500, inferred: true },
  { code: "CKT", name: "Che Kung Temple", ch: 90500, inferred: true },
  { code: "TAW", name: "Tai Wai", ch: 91600 },
  { code: "HIK", name: "Hin Keng", ch: 93500, inferred: true },
  { code: "DIH", name: "Diamond Hill", ch: 95000, inferred: true },
  { code: "KAT", name: "Kai Tak", ch: 98200 },
  { code: "SUW", name: "Sung Wong Toi", ch: 99500, inferred: true },
  { code: "TKW", name: "To Kwa Wan", ch: 100500, inferred: true },
  { code: "HOM", name: "Ho Man Tin", ch: 101200, inferred: true },
  { code: "HUH", name: "Hung Hom", ch: 102090 },
  { code: "ETS", name: "East Tsim Sha Tsui", ch: 103200 },
  { code: "AUS", name: "Austin", ch: 105700 },
  { code: "NAC", name: "Nam Cheong", ch: 107800 },
  { code: "MEF", name: "Mei Foo", ch: 110800 },
  { code: "TWW", name: "Tsuen Wan West", ch: 114800 },
  { code: "TLT", name: "Tai Lam Tunnel", ch: 118000, inferred: true, nonStation: true },
  { code: "KSR", name: "Kam Sheung Road", ch: 123800 },
  { code: "YUL", name: "Yuen Long", ch: 126500 },
  { code: "LOP", name: "Long Ping", ch: 128500, inferred: true },
  { code: "TIS", name: "Tin Shui Wai", ch: 131100 },
  { code: "SIH", name: "Siu Hong", ch: 134950 },
  { code: "TUM", name: "Tuen Mun", ch: 137250 },
];

/** Yard / facility stubs attached near a station column. */
const YARDS = [
  { at: "TAW", code: "TMC", label: "Tai Wai Depot", side: "down" },
  { at: "HUH", code: "HHS", label: "Hung Hom Stabling", side: "up" },
  { at: "AUS", code: "AUS-P", label: "Austin Pocket", side: "mid" },
  { at: "CIO", code: "CIO-P", label: "City One Pocket", side: "mid" },
  { at: "TIS", code: "TIS-P", label: "Tin Shui Wai Pocket", side: "mid" },
  { at: "TWW", code: "TWW-L", label: "TWW Loop", side: "up" },
  { at: "KSR", code: "PHD", label: "Pat Heung Depot", side: "down" },
];

const COL_W = 52;
const MARGIN_L = 48;
const MARGIN_R = 36;
const MARGIN_T = 56;
const MARGIN_B = 120;
const Y_UP = 70;
const Y_DN = 118;
const STATION_H = 28;
const STATION_W = 34;

function escapeXml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function mainAttachCh(transfers, trackName) {
  const hits = [];
  for (const t of transfers) {
    if (t.fromTrack === trackName && (t.toTrack === "TML_Up" || t.toTrack === "TML_Down")) {
      hits.push({ main: t.toTrack, ch: t.toS });
    }
    if (t.toTrack === trackName && (t.fromTrack === "TML_Up" || t.fromTrack === "TML_Down")) {
      hits.push({ main: t.fromTrack, ch: t.fromS });
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.ch - b.ch);
  return hits[Math.floor(hits.length / 2)].ch;
}

function classifyScissors(network) {
  /** @type {Map<string, { count: number, chs: number[], vias: string[] }>} */
  const byPrefix = new Map();
  for (const name of network.trackOrder) {
    if (!/_XOVER/i.test(name) && !/XOVER_/i.test(name)) continue;
    // Prefer tip joins that touch both mains (scissors)
    const up = network.transfers.some(
      (t) =>
        (t.fromTrack === name || t.toTrack === name) &&
        (t.fromTrack === "TML_Up" || t.toTrack === "TML_Up"),
    );
    const dn = network.transfers.some(
      (t) =>
        (t.fromTrack === name || t.toTrack === name) &&
        (t.fromTrack === "TML_Down" || t.toTrack === "TML_Down"),
    );
    if (!up || !dn) continue;
    const m = name.match(/^([A-Z0-9]+?)_/);
    const prefix = m ? m[1] : name.slice(0, 3);
    // Normalize EWL_KAT → KAT, EWL_HUH → HUH
    let code = prefix;
    if (prefix === "EWL") {
      const m2 = name.match(/^EWL_([A-Z0-9]+)/);
      code = m2 ? m2[1] : prefix;
    }
    const ch = mainAttachCh(network.transfers, name);
    const slot = byPrefix.get(code) ?? { count: 0, chs: [], vias: [] };
    slot.count += 1;
    if (ch != null) slot.chs.push(ch);
    slot.vias.push(name);
    byPrefix.set(code, slot);
  }
  return byPrefix;
}

function shortTurnKind(code, scissors) {
  // Map ETS → EXC band; TMC not a passenger station
  const hit = scissors.get(code);
  if (hit && hit.count >= 2) return "both"; // full scissors pair
  if (hit && hit.count === 1) return "one";
  // Pockets that allow turnback
  if (code === "CIO" || code === "AUS" || code === "TIS") return "one";
  if (code === "TWW") return "both"; // loop + scissors
  if (code === "TUM" || code === "WKS") return "both"; // termini
  return "none";
}

function stationFill(kind) {
  if (kind === "both") return { fill: "#2f9e44", split: false };
  if (kind === "one") return { fill: "#2f9e44", split: true };
  return { fill: "#adb5bd", split: false };
}

const text = readFileSync(join(root, "src/data/tml_alignment.csv"), "utf8");
const prepared = prepareTmlAlignments(text);
const network = buildTrackNetwork(prepared.alignments, 2);
const scissors = classifyScissors(network);

// Place columns
const n = STATIONS.length;
const width = MARGIN_L + n * COL_W + MARGIN_R;
const height = MARGIN_T + 200 + MARGIN_B;

function xAt(i) {
  return MARGIN_L + COL_W * i + COL_W / 2;
}

const parts = [];
parts.push(`<?xml version="1.0" encoding="UTF-8"?>`);
parts.push(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
);
parts.push(`  <title>TML ops track schematic (not to scale)</title>`);
parts.push(
  `  <desc>Signalling-style schematic: equal station spacing, Up/Down lanes, scissors as diagonals. From prepared network transfers — not geographic.</desc>`,
);
parts.push(`  <rect width="100%" height="100%" fill="#ffffff"/>`);

// Title
parts.push(
  `  <text x="${MARGIN_L}" y="28" font-family="Segoe UI, system-ui, sans-serif" font-size="16" font-weight="600" fill="#212529">Tuen Ma Line — track schematic (not to scale)</text>`,
);
parts.push(
  `  <text x="${MARGIN_L}" y="46" font-family="Segoe UI, system-ui, sans-serif" font-size="11" fill="#868e96">Prepared network · ${network.trackOrder.length} tracks · ${network.switches.length} switches · scissors from live tip joins</text>`,
);

const yTrack = MARGIN_T + 40;

// Continuous Up / Down rails
const x0 = xAt(0) - 18;
const x1 = xAt(n - 1) + 18;
parts.push(`  <g id="mains" stroke="#212529" stroke-width="2.2" fill="none" stroke-linecap="round">`);
parts.push(`    <line x1="${x0}" y1="${yTrack + Y_UP}" x2="${x1}" y2="${yTrack + Y_UP}"/>`);
parts.push(`    <line x1="${x0}" y1="${yTrack + Y_DN}" x2="${x1}" y2="${yTrack + Y_DN}"/>`);
// Terminus ticks
parts.push(
  `    <line x1="${x0}" y1="${yTrack + Y_UP - 6}" x2="${x0}" y2="${yTrack + Y_UP + 6}" stroke-width="2.5"/>`,
);
parts.push(
  `    <line x1="${x0}" y1="${yTrack + Y_DN - 6}" x2="${x0}" y2="${yTrack + Y_DN + 6}" stroke-width="2.5"/>`,
);
parts.push(
  `    <line x1="${x1}" y1="${yTrack + Y_UP - 6}" x2="${x1}" y2="${yTrack + Y_UP + 6}" stroke-width="2.5"/>`,
);
parts.push(
  `    <line x1="${x1}" y1="${yTrack + Y_DN - 6}" x2="${x1}" y2="${yTrack + Y_DN + 6}" stroke-width="2.5"/>`,
);
parts.push(`  </g>`);

// Lane labels
parts.push(
  `  <text x="${x0 - 8}" y="${yTrack + Y_UP + 4}" text-anchor="end" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#868e96">Up</text>`,
);
parts.push(
  `  <text x="${x0 - 8}" y="${yTrack + Y_DN + 4}" text-anchor="end" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#868e96">Down</text>`,
);

// Scissors / crossovers between adjacent station gaps when a station has scissors
parts.push(`  <g id="scissors" stroke="#212529" stroke-width="1.6" fill="none">`);
for (let i = 0; i < n; i++) {
  const st = STATIONS[i];
  const kind = shortTurnKind(st.code, scissors);
  if (kind === "none" && !scissors.has(st.code)) continue;
  const x = xAt(i);
  // Draw X scissors centered just before the station box
  const cx = x - 10;
  const yu = yTrack + Y_UP;
  const yd = yTrack + Y_DN;
  const half = 10;
  if (kind === "both" || scissors.has(st.code)) {
    parts.push(
      `    <line x1="${cx - half}" y1="${yu}" x2="${cx + half}" y2="${yd}"/>`,
    );
    parts.push(
      `    <line x1="${cx - half}" y1="${yd}" x2="${cx + half}" y2="${yu}"/>`,
    );
  } else if (kind === "one") {
    // Single diagonal (pocket / one-way turn)
    parts.push(
      `    <line x1="${cx - half}" y1="${yu}" x2="${cx + half}" y2="${yd}"/>`,
    );
  }
}
parts.push(`  </g>`);

// Stations (skip non-station ops nodes — scissors drawn above)
parts.push(`  <g id="stations">`);
for (let i = 0; i < n; i++) {
  const st = STATIONS[i];
  const kind = shortTurnKind(st.code, scissors);
  const x = xAt(i) - STATION_W / 2;
  const y = yTrack + (Y_UP + Y_DN) / 2 - STATION_H / 2;
  if (st.nonStation) {
    parts.push(
      `    <text x="${xAt(i)}" y="${yTrack + Y_DN + 28}" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-size="9" fill="#868e96"><title>${escapeXml(st.name)}</title>${escapeXml(st.code)}</text>`,
    );
    continue;
  }
  const { fill, split } = stationFill(kind);
  const tip = `${st.name}${st.inferred ? " (interp.)" : ""} · short-turn: ${kind}`;
  if (split) {
    parts.push(
      `    <rect x="${x}" y="${y}" width="${STATION_W / 2}" height="${STATION_H}" fill="${fill}" stroke="#212529" stroke-width="1"><title>${escapeXml(tip)}</title></rect>`,
    );
    parts.push(
      `    <rect x="${x + STATION_W / 2}" y="${y}" width="${STATION_W / 2}" height="${STATION_H}" fill="#ced4da" stroke="#212529" stroke-width="1"/>`,
    );
  } else {
    parts.push(
      `    <rect x="${x}" y="${y}" width="${STATION_W}" height="${STATION_H}" fill="${fill}" stroke="#212529" stroke-width="1" rx="1"><title>${escapeXml(tip)}</title></rect>`,
    );
  }
  parts.push(
    `    <text x="${xAt(i)}" y="${y + STATION_H / 2 + 4}" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-size="11" font-weight="600" fill="#212529">${escapeXml(st.code)}</text>`,
  );
}
parts.push(`  </g>`);

// Yard stubs
parts.push(`  <g id="yards" stroke="#212529" stroke-width="1.5" fill="none">`);
for (const yrd of YARDS) {
  const idx = STATIONS.findIndex((s) => s.code === yrd.at);
  if (idx < 0) continue;
  const x = xAt(idx);
  const yu = yTrack + Y_UP;
  const yd = yTrack + Y_DN;
  if (yrd.side === "up") {
    parts.push(`    <path d="M${x + 8} ${yu} L${x + 18} ${yu - 28} L${x + 40} ${yu - 28}"/>`);
    parts.push(
      `    <polygon points="${x + 40},${yu - 28} ${x + 34},${yu - 32} ${x + 34},${yu - 24}" fill="#212529"/>`,
    );
    parts.push(
      `    <text x="${x + 44}" y="${yu - 24}" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#495057">${escapeXml(yrd.code)}</text>`,
    );
  } else if (yrd.side === "down") {
    parts.push(`    <path d="M${x + 8} ${yd} L${x + 18} ${yd + 28} L${x + 40} ${yd + 28}"/>`);
    parts.push(
      `    <polygon points="${x + 40},${yd + 28} ${x + 34},${yd + 24} ${x + 34},${yd + 32}" fill="#212529"/>`,
    );
    parts.push(
      `    <text x="${x + 44}" y="${yd + 32}" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#495057">${escapeXml(yrd.code)}</text>`,
    );
  } else {
    // mid pocket between tracks extending right
    const ym = (yu + yd) / 2;
    parts.push(`    <path d="M${x + 14} ${yu} L${x + 26} ${ym} L${x + 14} ${yd}"/>`);
    parts.push(`    <line x1="${x + 26}" y1="${ym}" x2="${x + 42}" y2="${ym}"/>`);
    parts.push(
      `    <polygon points="${x + 42},${ym} ${x + 36},${ym - 4} ${x + 36},${ym + 4}" fill="#212529"/>`,
    );
    parts.push(
      `    <text x="${x + 46}" y="${ym + 4}" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#495057">${escapeXml(yrd.code)}</text>`,
    );
  }
}
parts.push(`  </g>`);

// MOL–EAL spur near TAW
{
  const idx = STATIONS.findIndex((s) => s.code === "TAW");
  const x = xAt(idx);
  const yu = yTrack + Y_UP;
  parts.push(`  <g id="mol" stroke="#212529" stroke-width="1.5" fill="none">`);
  parts.push(`    <path d="M${x - 14} ${yu} L${x - 24} ${yu - 22} L${x - 48} ${yu - 22}"/>`);
  parts.push(
    `    <polygon points="${x - 48},${yu - 22} ${x - 42},${yu - 26} ${x - 42},${yu - 18}" fill="#212529"/>`,
  );
  parts.push(
    `    <text x="${x - 52}" y="${yu - 26}" text-anchor="end" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#495057">MOL/EAL</text>`,
  );
  parts.push(`  </g>`);
}

// Legend (below track — reference style)
const ly = yTrack + Y_DN + 56;
parts.push(`  <g id="legend" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#343a40">`);
parts.push(
  `    <text x="${MARGIN_L}" y="${ly}" font-size="11" font-weight="600">Stations</text>`,
);
parts.push(
  `    <rect x="${MARGIN_L}" y="${ly + 10}" width="28" height="18" fill="#2f9e44" stroke="#212529"/>`,
);
parts.push(
  `    <text x="${MARGIN_L + 34}" y="${ly + 23}">short-turning both directions (live scissors / terminus)</text>`,
);
parts.push(
  `    <rect x="${MARGIN_L}" y="${ly + 36}" width="14" height="18" fill="#2f9e44" stroke="#212529"/>`,
);
parts.push(
  `    <rect x="${MARGIN_L + 14}" y="${ly + 36}" width="14" height="18" fill="#ced4da" stroke="#212529"/>`,
);
parts.push(
  `    <text x="${MARGIN_L + 34}" y="${ly + 49}">short-turning one direction (pocket / single scissors)</text>`,
);
parts.push(
  `    <rect x="${MARGIN_L}" y="${ly + 62}" width="28" height="18" fill="#adb5bd" stroke="#212529"/>`,
);
parts.push(
  `    <text x="${MARGIN_L + 34}" y="${ly + 75}">no short-turning in package (interpolated stop)</text>`,
);
parts.push(
  `    <text x="${MARGIN_L + 420}" y="${ly + 23}" fill="#495057">Arrow stubs = depot / pocket / MOL–EAL</text>`,
);
parts.push(`  </g>`);

parts.push(
  `  <text x="${MARGIN_L}" y="${height - 16}" font-family="Segoe UI, system-ui, sans-serif" font-size="10" fill="#868e96">Not to geographic scale · station order ≈ chainage WKS→TUM · grey codes without live scissors are interpolated passenger stops</text>`,
);

parts.push(`</svg>`);

const svg = parts.join("\n");
const outPath = join(outDir, "track_ops_schematic.svg");
writeFileSync(outPath, svg);

const summary = {
  out: outPath,
  stations: STATIONS.map((s) => ({
    code: s.code,
    kind: shortTurnKind(s.code, scissors),
    scissors: scissors.get(s.code)?.count ?? 0,
  })),
  scissorsPrefixes: [...scissors.entries()].map(([k, v]) => ({
    code: k,
    count: v.count,
    vias: v.vias,
  })),
};
writeFileSync(
  join(outDir, "track_ops_schematic.json"),
  JSON.stringify(summary, null, 2),
);
console.log(JSON.stringify(summary, null, 2));
