# NSL Track Runner (POC)

**Proprietary data:** `src/data/test_alignment.csv` (and related alignment CSVs)
may be committed to **private** git for this project. Do **not** include them in
public publish / packages / redistributed builds. Agents (Grok / Cursor) must not
disclose coordinates or sheet contents outside this workspace, nor use them for
model training.

Browser proof-of-concept: reconstruct every alignment in `test_alignment.csv`,
draw the full network, and drive a train that can change tracks through switches
at HUH and CES crossovers.

## Run

```bash
cd poc/eal-track-sim
npm install
npm run dev
```

Open the printed local URL.

**Controls:** `W`/`↑` accelerate, `S`/`↓` brake, `Space` stop, `T` toggle nearest
switch. Click a switch marker on the map or a lever in the switch panel. Drag to
pan, scroll to zoom.

## What it demonstrates

1. **CSV import** of all named alignments (NSL Up/Down, CES Up/Down, HUH & CES crossovers).
2. **Shared HK1980 origin** so tracks overlay correctly in plan view.
3. **Geometry kernel**: straights, clothoids, arcs, compound spirals, SS/CC, signed radii.
4. **Switch network**: NORMAL stays through; REVERSE takes the crossover/branch. Leaving a crossover always rejoins the destination main.
5. **1D train motion** on the active track’s chainage with a simple curvature speed limit.

## Switches

| Switch | Role |
| --- | --- |
| 6701 | Tangent diverge (~Up PC): through `NSL_Up` from POB; overlapped `NSL_Down` head truncated |
| HUH Xover 1 | NSL_Down ↔ NSL_Up via `NSL_HUH_XOVER_1` |
| HUH Xover 2 | NSL_Up ↔ NSL_Down via `NSL_HUH_XOVER_2` |
| CES Up join | Divergence of `NSL_CES_Up` from `NSL_Up` (overlap to POE ignored) |
| CES Down join | Divergence of `NSL_CES_Down` from `NSL_Down` (overlap to POE ignored) |
| CES Xover 1 (A/B) | Scissors points at both ends of `NSL_CES_XOVER_1` |
| CES Xover 2 (A/B) | Scissors points at both ends of `NSL_CES_XOVER_2` |
