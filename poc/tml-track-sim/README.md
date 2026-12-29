# TML Track Runner (POC)

Separated Tuen Ma Line alignment package.

**Proprietary:** `tml_alignment.csv`, source exports, and `ANALYSIS.md` may live
in **private** git for this project. Do **not** put them in public publish /
public packages / redistributed `dist/`. Agents (Grok / Cursor) must not disclose
coordinates or sheet contents outside this workspace, nor use them for training.

See `ANALYSIS.md` for overlap / mismatch / non-tangent join findings.

## Data setup

Place a filtered or full proprietary CSV at `src/data/tml_alignment.csv`
(regenerate with `poc/eal-track-sim/scripts/analyze_tml_joins.mjs` from your
authorized export if needed). Packages are `"private": true`; `.npmignore`
excludes CSVs from any accidental publish.

## Run

```bash
cd poc/tml-track-sim
npm install
npm run dev
```

**Controls:** `W`/`↑` accelerate, `S`/`↓` brake, `Space` stop, `T` toggle nearest
switch. Drag to pan, scroll to zoom.

## What it includes

1. Filtered CSV: `TML_Up`, `TML_Down`, and vias near the mains (legacy MOS / never-built omitted)
2. Geometry kernel with EQN remapping, sheet tangents, chord-bisector arcs
3. **Non-mainline sense normalize** (MOS → TML): reverse opposed vias; optional ±R fix
4. Auto-wired scissors when both tips snap onto opposite mains (≤ 2 m)
5. Plan-stacked Up/Down corridors are informational (vertical separation — not a join)

## Data note

Plan-stacked (vertically separated, not joins): ~99000–101100 and
~104280–104370. Plan view overlays them; they do not transfer. See
ANALYSIS.md. Vertical alignment will clarify clearance later.
