/**
 * Proprietary listing: all control points + continuous chainage.
 * Output is gitignored; do not put in public publish.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAlignmentCsv } from "../src/data/parseAlignmentCsv.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const csvPath = join(root, "src", "data", "tml_alignment.csv");
const outDir = join(root, "scripts");
const outHtml = join(outDir, "control_points.html");
const outJson = join(outDir, "control_points.json");

const text = readFileSync(csvPath, "utf8");
const alignments = parseAlignmentCsv(text).sort((a, b) =>
  a.name.localeCompare(b.name),
);

const payload = alignments.map((a) => ({
  name: a.name,
  count: a.points.length,
  sMin: a.points[0]?.chainage ?? null,
  sMax: a.points[a.points.length - 1]?.chainage ?? null,
  points: a.points.map((p, i) => ({
    i: i + 1,
    type: p.type,
    chainage: p.chainage,
    rawChainage: p.rawChainage ?? null,
    prefix: p.chainagePrefix ?? "",
  })),
}));

mkdirSync(outDir, { recursive: true });
writeFileSync(outJson, JSON.stringify(payload, null, 2));

const total = payload.reduce((n, a) => n + a.count, 0);
const sections = payload
  .map((a) => {
    const rows = a.points
      .map(
        (p) =>
          `<tr><td>${p.i}</td><td>${p.type}</td><td class="m">${p.chainage.toFixed(3)}</td><td class="m">${p.rawChainage != null ? p.rawChainage.toFixed(3) : "—"}</td><td class="m">${p.prefix || "—"}</td></tr>`,
      )
      .join("\n");
    return `<section id="${a.name}"><h2>${a.name} <span>${a.count} pts · ${a.sMin?.toFixed(2)} … ${a.sMax?.toFixed(2)} m</span></h2><table><thead><tr><th>#</th><th>Type</th><th>Chainage (m)</th><th>Raw</th><th>Prefix</th></tr></thead><tbody>${rows}</tbody></table></section>`;
  })
  .join("\n");

const nav = payload
  .map((a) => `<a href="#${a.name}">${a.name} (${a.count})</a>`)
  .join(" · ");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>TML control points (local / proprietary)</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;margin:1.5rem;color:#1a1f24;background:#f4efe6}
h1{font-size:1.4rem;margin:0 0 .35rem}
.meta{color:#5c6770;margin-bottom:1rem}
nav{margin:1rem 0;line-height:1.8}
nav a{color:#1f6f8b;text-decoration:none;margin-right:.25rem}
section{margin:1.5rem 0;padding:1rem;background:#fff;border-radius:10px;border:1px solid rgba(0,0,0,.08)}
h2{margin:0 0 .75rem;font-size:1.05rem}
h2 span{font-weight:400;color:#5c6770;font-size:.85rem;margin-left:.5rem}
table{width:100%;border-collapse:collapse;font-family:ui-monospace,monospace;font-size:12px}
th,td{text-align:left;padding:.28rem .4rem;border-bottom:1px solid #eee}
th{color:#5c6770;font-size:11px;text-transform:uppercase}
.m{font-variant-numeric:tabular-nums}
.banner{background:#fff3cd;border:1px solid #e6d089;padding:.6rem .8rem;border-radius:8px;margin-bottom:1rem}
</style>
</head>
<body>
<p class="banner"><strong>Proprietary — local only.</strong> Do not share or commit.</p>
<h1>TML control points</h1>
<p class="meta">${payload.length} alignments · ${total} geometry control points · continuous chainage after EQN remap</p>
<nav>${nav}</nav>
${sections}
</body>
</html>`;

writeFileSync(outHtml, html);
console.log(`Wrote ${outHtml}`);
console.log(`Wrote ${outJson}`);
console.log(`${payload.length} alignments, ${total} points`);
