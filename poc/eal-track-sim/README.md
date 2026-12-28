# EAL Track Runner (POC)

Browser proof-of-concept: reconstruct `EAL_Down_HUH` horizontal alignment from control points (POB / TS / SC / CS / ST / PC / PT / POE) and drive a train along chainage.

## Run

```bash
cd poc/eal-track-sim
npm install
npm run dev
```

Open the printed local URL. Keys: `W`/`↑` accelerate, `S`/`↓` brake, `Space` stop. Drag to pan, scroll to zoom.

## What it demonstrates

1. **Import** of spreadsheet-style control points (Northing / Easting / chainage / spiral length / radius).
2. **Geometry kernel**: straights, clothoids (κ linear in s), circular arcs; hand of curve inferred from tangent × chord.
3. **Local origin** at POB to avoid large HK1980 Grid float error.
4. **1D train motion** on chainage with a simple curvature speed limit.

## Notes

- PC coordinates were adjusted so ST→PC is a true tangent of length Δchainage (spreadsheet OCR of PC northing looked inconsistent with chainage).
- PT chainage was blank in the sample; set equal to the following coincident TS.
- Cant column empty → treated as 0.
- Soft-snaps each element end to the next control point so integration drift does not accumulate.
