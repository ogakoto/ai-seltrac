# TML Track Runner (POC)

Separated Tuen Ma Line alignment package.

**Proprietary:** `tml_alignment.csv`, `tml_vertical_alignment.csv` (VA → 3D elev),
source exports, and `ANALYSIS.md` may live
in **private** git for this project. Do **not** put them in public publish /
public packages / redistributed `dist/`. Agents (Grok / Cursor) must not disclose
coordinates or sheet contents outside this workspace, nor use them for training.

See `ANALYSIS.md` for overlap / mismatch / non-tangent join findings.

## Data setup

`src/data/tml_alignment.csv` holds mains + yards + Tai Wai Depot plain `TMC_*`
(`New_TMC_*` parked / omitted for now). Expand from a full authorized export:

```bash
npx tsx scripts/expand_from_source.mjs <path-to-test_alignment.csv> --include-depot --write
```

Packages are `"private": true`; `.npmignore` excludes CSVs from any accidental publish.

## Run

```bash
cd poc/tml-track-sim
npm install
npm run dev
```

`dev` rebuilds the network from CSV each refresh (~20–30s). For a fast loop after the
first precompute:

```bash
npm run dev:fast   # prebuild → .local/tml_network.json, then Vite --mode prebuilt
```

**Controls:** `W`/`↑` accelerate, `S`/`↓` brake, `Space` stop, `T` toggle nearest
switch. Drag to pan, scroll to zoom.

## Builds

| Script | Data | Notes |
| --- | --- | --- |
| `npm run build` | prebuilt network | Private/internal. Fast boot; geometry still proprietary — do not redistribute |
| `npm run build:public` | stub demo network | Safe for public `dist/` — no TML CSV / coordinates |

Never publish `src/data/*.csv`, `.local/tml_network.json`, or a private `dist/` that
embeds prebuilt TML geometry.

## Sync with 3D drive

To link this map with `tml-drive-3d` (switch throws both ways; 3D train drawn here):

```bash
# terminal 1 — sync hub
cd poc/tml-sync && npm install && npm run dev

# terminal 2 — this app (:5173)
cd poc/tml-track-sim && npm run dev

# terminal 3 — 3D drive (:5174)
cd poc/tml-drive-3d && npm run dev
```

HUD **Sync** shows `offline` / `online` / `linked`. While linked and receiving poses
from 3D, local train keys are paused and the map follows the remote train.

## What it includes

1. CSV: `TML_Up`, `TML_Down`, PHD/HHS/AUS yards, station scissors, Tai Wai Depot plain `TMC_*` (`New_TMC_*`, `TMC_*_TMC###`, legacy MOS `*_X` omitted)
2. Geometry kernel with EQN remapping, sheet tangents, chord-bisector arcs
3. **Non-mainline sense normalize** (MOS → TML): reverse opposed vias; optional ±R fix
4. **SPHD/PHD realign combines** (`COMB_PHD_W11/W12/M1/M2`): SPHD new + old tail; sources omitted
5. Trim virtual-tangent tip stubs (`POB→PC` / `PT→POE` on main **or** via); switches on sheet controls
6. Auto-wire scissors, tip joins, and via↔via joins
7. Plan-stacked Up/Down corridors are informational (vertical separation — not a join)

## Data note

Plan-stacked (vertically separated, not joins): ~99000–101100 and
~104280–104370. Plan view overlays them; they do not transfer. See
ANALYSIS.md. Vertical alignment will clarify clearance later.
