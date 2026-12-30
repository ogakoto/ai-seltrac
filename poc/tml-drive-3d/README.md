# TML Drive 3D

3D train-driving POC over the prepared **Tuen Ma Line** track network (mains,
scissors, pockets, Tai Wai / Pat Heung / Hung Hom yards). Switches can be thrown
so the train follows any tip-wired route.

Built with Vite + TypeScript + Three.js. Alignment / network / train physics are
**reused** from [`../tml-track-sim`](../tml-track-sim) via path alias `@tml/*`
(single source for BV8 fillets, sheet corrections, combines).

## Run

```bash
cd poc/tml-drive-3d
npm install
npm run dev
```

Open the printed local URL (often `http://127.0.0.1:5174/` — if busy, Vite picks the next port).

This is a **separate** app from `tml-track-sim` (2D plan runner on :5173). Run from `poc/tml-drive-3d`, not from inside `tml-track-sim`.

`dev` rebuilds from CSV each load. Faster:

```bash
npm run dev:fast   # prebuild network in tml-track-sim, then --mode prebuilt
```

## Builds

| Script | Data | Notes |
| --- | --- | --- |
| `npm run build` | prebuilt TML network | Private/internal only — do not redistribute `dist/` |
| `npm run build:public` | stub demo | Public-safe; no proprietary CSV / TML coordinates in the bundle |

## Sync with 2D map

Start the hub first, then both apps:

```bash
cd poc/tml-sync && npm install && npm run dev
# then tml-track-sim (:5173) and this app (:5174)
```

Both sides can throw switches (last-write-wins via hub `seq`). This app publishes
train pose ~15 Hz; the 2D map mirrors it when linked. HUD **Sync** shows connection
state. Shared client: `@tml/sync/*`.

## Controls

| Input | Action |
| --- | --- |
| W / ↑ | Throttle |
| S / ↓ | Brake / reverse throttle |
| Space | Emergency brake |
| C | Chase ↔ cab camera |
| Tab / F | Focus nearest switch |
| `[` `]` | Cycle nearby switches |
| Enter | Toggle focused switch (normal ↔ reverse) |
| Click marker / list row | Focus + toggle switch |
| R / Respawn | Restart on selected spawn track |

## Notes

- World uses VA elev on mains (`tml_vertical_alignment.csv` via prebuild/live);
  vias inherit tip levels. Local east/north/elev → Three.js X/−Z/Y.
- Motion is track-constrained; routing uses the same transfer graph as the 2D sim.
- **Proprietary:** alignment CSV and prebuilt `.local/tml_network.json` live under
  `tml-track-sim`. Use `build:public` for any redistributable `dist/`.

## Smoke checks

Headless: `npm run smoke` (network boot, TMC tip enter, TAW scissors Up→Down).

Manual:

1. Spawn `TML_Down`, accelerate, confirm continuous motion along the main.
2. Focus a scissors switch near a station xover, throw **reverse**, pass the
   gate onto the opposite main via the xover.
3. Spawn `TMC_TT2` / stabling, throw tip switches, enter a siding track.
