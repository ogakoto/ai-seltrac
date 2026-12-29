# TML alignment analysis

Source: full `test_alignment.csv` (2132 rows, 196 named alignments; legacy
`*_X` omitted at parse). Package `src/data/tml_alignment.csv` now holds mains +
all non–Tai Wai Depot vias (128 alignments). **Skipped:** 64 `TMC_*` /
`New_TMC_*` depot internals (existing mainline-adjacent `TMC_TT1` /
`TMC_TT_XOVER_2/4A/4B` kept). Rebuild: `npx tsx scripts/expand_from_source.mjs
<path-to-full.csv> --write`.

## Inventory

| Alignment | Geom pts | Continuous chainage | EQN seams |
| --- | ---: | --- | ---: |
| `TML_Up` | 446 | 81177 → 140195 | 17 (S3→S2→S→U→Ua→U1…→U11) |
| `TML_Down` | 486 | 81172 → 140225 | 17 (N3→N2→N→D→Da→D1…→D11) |

Plus ~126 non-mainline vias in package (station scissors, pockets, PHD/HHS/AUS
yards, MOL–EAL connection, kept `TMC_TT*` links). Full source also has Tai Wai
Depot fan (excluded).

EQN remapping (same as NSL POC) produces monotonic continuous stationing on both
mains — no chainage reversals after offset.

## Plan-stacked corridor (not a join): ~99000–101100

**~1.23 km of identical plan (N/E) geometry** between Up and Down — expected
**vertical separation**, not a track join or data copy error. In plan view the
roads overlay; they remain independent alignments separated in elevation.
Vertical alignment work will make this explicit.

| | |
| --- | --- |
| Up chainage | ≈ 99852 … 101082 |
| Down chainage | ≈ 99860 … 101091 |
| Plan separation | ~mm (shared N/E control stations under `Ua` / `Da`) |
| Status | Grade-separated / stacked — **do not wire as a transfer** |

Same situation (plan-close, **vertically separated** — not a join):

- Up 104285…104366 ↔ Down 104280…104361 — plan sep ≈ 0.21 m
- `TMC_TT1` end (~92734) ↔ Down — plan sep ≈ 1.8 m, dH 0° (**VA later**; not a join)

Other tight plan approach (confirm with VA if needed):

- Up 136150…136158 ↔ Down 136173…136181 — plan sep ≈ 0.20 m

Accepted **free tips** (not wiring defects):

- `CIO_POCKET_TRACK` start — real **POB**, does not connect to any track
- `TIS_Pocket_Track` end — real **POE**, does not connect to any track

## Reconstruction residuals (after kernel fix)

| Alignment | Max residual | Notes |
| --- | ---: | --- |
| `TML_Down` | **~0.12 m** | Clean |
| `TML_Up` | **~mm-scale** after sheet-tangent snap at U11 ST/TS (was 5.5 m) |

### Kernel bug that was blocking TML (fixed in geometry)

Near-coincident `PT→PC` / `ST→TS` splices (Δch ≈ 0.0001 m) used `headingOf` on
a ~0 chord and invented a garbage tangent (e.g. −90°). That broke the following
`PC→CS` arc:

| Before fix | After fix |
| --- | --- |
| `TML_Up` max 131 m at `PC→CS` @87030 | 5.5 m (unrelated tail curve) |
| `TML_Down` max 44 m at `CC→CS` @87008 | 0.12 m |

Also: `SC→CC` is now classified as an arc pair (Down used that pattern).

### Remaining Up mismatch near U11 135+967 / ~136 km (addressed)

Tight `ST`/`TS` at U11 135+967.54 (~1 mm apart) was being integrated as a
micro-straight from noisy XY, which skewed the outbound heading and cascaded
into ~5.5 m residual on the following R=900 curve. Sheet **Tangent Northing/
Easting 1–2** define a stable common tangent (colinear T1→P→T2); the kernel now
snaps ST/TS (and other sheet-tangent points) from those columns instead of the
mm-scale chord.

Chord-vs-chainage “mismatches” on long arcs (ratio 0.94–0.99) are expected
(chord < arc length) and are **not** data errors.

## MOS → TML chainage sense (non-mainline recalculated)

Segments that join `TML_Up` / `TML_Down` (especially before ~92800) often come
from the former **MOS Rail** alignment, whose stationing increased **toward
Easting**. After EWL / West Rail into **TML**, mainline chainage was **reversed
and recalculated**.

**POC handling** (`normalizeNonMainlineToMainSense`): every alignment **except**
`TML_Up` / `TML_Down` is checked against the mains. If both tips snap on and via
chainage runs **against** increasing main chainage, the via is **reversed**
(point order, PC↔PT / TS↔ST, chainage remap, ±R moved to the new curve start and
flipped). If tip through-tangents still sit ~θ off the main, ±R is flipped to
match. Mainline geometry is never modified.

Examples reversed: `WKS_*`, `HEO_*`, `TAW_XOVER_MX1A/B`, `CIO_POCKET_*`, …
— TML-native scissors such as `KSR_*` (~124000) stay as exported when already
aligned.

### Omitted (not in POC)

Dropped from `tml_alignment.csv` and at parse time (`omitLegacyAlignments`):

| Alignment | Reason |
| --- | --- |
| `TMC_TT1_X`, `TMC_TT2_X` | Legacy MOS Rail TT; superseded by realigned `TMC_TT*` |
| `HIK_XOVER_A_X`, `HIK_XOVER_B_X` | Provisioned only since day one; never built |

## Cross-alignment joins (via tip → main)

Recheck after chord-bisector + sheet-tangent fixes (before legacy omit): tips
within 2 m of a main → **108**; **OK=98**, remaining issues **10**. With the
four legacy / provisioned vias removed, those tip gaps no longer apply.

### Same cause as KSR first PC→PT (chord used as start tangent) — fixed

These now reconstruct with ~0 residual and **0° tip dH** to the main:

`KSR_XOVER_MX19A/B`, `KSR_XOVER_MX18A`, `HEO_XOVER_MX3`, `WKS_XOVER_MX4A/B`,
`AUS_POCKET_TRACK_C1/C2`, `PHD_POCKET_TRACK*`, `ETS_XOVER_A/B`,
`TMC_TT_XOVER_2`, `TMC_TT_XOVER_4A`, …

First-arc `Δ(chord, usedStart)` is now the correct `θ/2` (e.g. KSR 5.55°,
HEO 3.40°), not a leftover heading error.

### Remaining — **not** the chord-start bug

Via internal residuals are all ≤1 mm; tips still flagged for other reasons.
Several sit in the **pre-92800 MOS** zone above.

| Via | What we see | Verdict |
| --- | --- | --- |
| `TAW_XOVER_MX1A/B` (~91650) | After reverse + ±R fix → **0°** tip dH | MOS sense + hand; handled by normalizer |
| `TMC_TT1` end (~92734) | Plan sep ~1.8 m, dH 0° vs Down | **VA later** — not a join |
| `TWW_EMG_SIDING` end | joins `TWW_LOOP_TRACK` after PT→POE trim | Handled |

Tai Wai Depot (`TMC_*` / `New_TMC_*` fan) intentionally **not** loaded.
PHD / HHS / SPHD / AUS yard internals are now in-package and tip-wired via
intermediate roads.

## Intentional near-coincident splices (OK)

On both mains, sub-mm `PT→PC` and `ST→TS` pairs mark radius / spiral changes at
the same station. After the heading-preserve fix they reconstruct cleanly.

## Virtual-tangent tip stubs (ignored for switch placement)

Many non-mainline sheets add **POB→PC** / **PT→POE** segments that lie fully on
a main so the diverge curve/spiral has a stable construction tangent. Those
stubs are **not** track to drive; the real switch sits at the inner control
(typically via **PC** / **PT**), optionally coincident with a main control
(**ST** / **TS** / **PC** / …).

POC handling (`trimViaTipStubs` in `trackNetwork.ts`):

1. Detect tip segments fully on a host (Up/Down **or another via**) — sep ≤ 0.5 m, dH ≤ 1°
2. Truncate the via to the inner control (drop the stub)
3. Seat each switch on a sheet control: prefer a coincident **host** control,
   else the trimmed **via tip** control XY with host chainage at that point
4. Wire opposite-main scissors, single-main tip joins, **and via↔via** tip joins

Re-check: `npx tsx scripts/reeval_switch_controls.mjs`  
Stub inventory: `npx tsx scripts/find_ignoreable_tip_overlaps.mjs`

Examples trimmed: `TLT_XOVER_MX13*`, `MEF_XOVER_MX5*`, `TWW_XOVER_MX9*` /
`MX10*`, `YUL_XOVER_TX22*`, `TIS_Pocket_Track*`, `NAC_XOVER_MX3*`,
`SIH_XOVER_TX31*`, `TUM_XOVER_TX32*`, `CIO_POCKET_*`, `TWW_LOOP_TRACK`, …

Still **not** a join (plan proximity only): `TMC_TT1` end (~1.8 m / vertical).
`TWW_EMG_SIDING` end joins **`TWW_LOOP_TRACK`** after trimming loop-overlap `PT→POE`.

## Expanded package (non–Tai Wai Depot)

Loaded **+59** alignments from full source (HHS stabling / cleaning /
inspection, `AUS_POCKET_TRACK`, PHD W/M/P/LT/E* throat, SPHD E/M/W/P*).  
Live network: **127** tracks, **211** switches, **55** stub trims,
**0** off-control seats.  
Re-check: `npx tsx scripts/list_followups.mjs` /
`npx tsx scripts/analyze_expanded.mjs`

`AUS_POCKET_TRACK_C1–C4` now tip-join the parent `AUS_POCKET_TRACK` (prior
C2/C4 pocket↔pocket near-misses cleared). HHS stabling fan wires at diverge
PCs; free **POE**s sit ~4.25 m from neighbouring sidings (parallel buffer —
not joins).

Stub trim skips **POB→POE-only** sheets (e.g. `SPHD_P03`) so a full-body
overlap cannot wipe the track.

## Follow-up inventory (live network)

### Accepted (not defects)

| Item | Tip | Notes |
| --- | --- | --- |
| `TMC_TT1` end | `POE` | Lower than main — **VA later**; do not wire |
| `CIO_POCKET_TRACK` start | `POB` | Real free tip |
| `TIS_Pocket_Track` end | `POE` | Real free tip |
| `SPHD_E05-TP` end | `PT` | **Trap point** for protection — not a running join to `SPHD_E05` |
| HHS stabling `*Siding_*` ends | `POE` | Parallel free ends (~4.25 m centres) |
| `PHD_SZ` end / `PHD_EW1` end / LT/M/P free POBs | | Yard free tips / buffer ends |

### Anomalies / open

| Item | Tip | Nearest | Sep | dH | Notes |
| --- | --- | --- | ---: | ---: | --- |
| `SPHD_W11` end | `PT` | `PHD_W11` | **0.05 m** | **0.8°** | Wired; small residual |
| `PHD_E5T` end | `POE` | `SPHD_E05` | ~0.56 m | **4.3°** | Near; dH blocks wire |
| `SPHD_M02` | `PT→PC` @1213 | — | residual **0.20 m** | — | Reconstruction hotspot |

## PHD old / new overlays (plan)

Script: `npx tsx scripts/analyze_phd_overlays.mjs`  
PHD sheets mix pre-TML and realigned geometry. Pairs below share long plan
runs that are **not** intentional parallel roads (~4 m centres) or tip stubs.

### Nonsensical — body coincident (keep one)

| Pair | What we see | Verdict |
| --- | --- | --- |
| `SPHD_E03` ↔ `PHD_E1_E3` | **~95%** of `SPHD_E03` (~835 m) on `PHD_E1_E3`, sep≈0.3 m | Duplicate corridor — `SPHD_E03` is redundant |
| `SPHD_P4A` ↔ `PHD_P4A` | Short `SPHD_P4A` (~83 m, POB→POE) lies on start of `PHD_P4A` | Remnant / virtual stub — not a second road |
| `XPHD01` ↔ `PHD_E1_E3` | **~84%** of `XPHD01` on `E1_E3` tip | Xover body on host (tip-join OK; not a parallel main) |

### Realignment overlays — shared throats, mid shifted ~8 m

Both alignments present → double-drawn mid corridor (not a second track).

| Pair | Shared | Mid offset | Notes |
| --- | --- | --- | --- |
| `PHD_E1_E3` ↔ `SPHD_E05` | ~0.5 km at common ends | **~8 m** over ~1230–2090 | Old combined E1–E3 vs realigned E05; do not treat as two mains |
| `PHD_M2` ↔ `SPHD_M02` | see dedicated study below | **~8 m** over ~1157–1319 | Combined as `COMB_PHD_M2` |

`PHD_M1` ↔ `SPHD_M01` share ~175 m then diverge (approach / partial realign —
review which is current).

### Study: `PHD_M2` ↔ `SPHD_M02` (SPHD = new, incomplete replace)

Script: `npx tsx scripts/study_phd_m2_sphd_m02.mjs`

| | `PHD_M2` (old / longer) | `SPHD_M02` (new / shorter) |
| --- | ---: | ---: |
| Span | 974.8 → 2203.6 (**1229 m**) | 974.8 → 1775.9 (**801 m**) |
| Start | same `PC@974.8` (both from `SPHD_W11`) | same |
| End | `PT@2203.6` → **`PHD_W2`** | `POE@1775.9` → **back onto `PHD_M2`** (sep ~0.3 m) |

Along `PHD_M2` chainage:

| Zone | M2 ch | Length | Relation |
| --- | --- | ---: | --- |
| Shared throat | 975–1143 | ~168 m | Coincident (sep ≤0.6 m) |
| **Realign bulge** | 1157–1319 | ~162 m | Lateral **~2→8→2 m**; new uses R=−180, old R=−200 |
| Shared again | 1331–1777 | ~446 m | Coincident; `SPHD_M02` ends here |
| **Old-only tail** | 1789–2204 | ~**415 m** | `SPHD_M02` gone — still needed for yard east |

So `SPHD_M02` covers ~⅔ of the M2 corridor (coinc + bulge) then **hands back** to
`PHD_M2`. It does **not** replace the ~415 m tail.

Branch tips split by generation inside / near the bulge:

| Join | Host (as wired) | Notes |
| --- | --- | --- |
| `PHD_W10` start | **`SPHD_M02`** @1087 | New side |
| `SPHD_M01` start | **`SPHD_M02`** @1235 | New side (in bulge) |
| `PHD_W11` start | **`PHD_M2`** @1150 | Old side (bulge onset) |
| `PHD_W12` start | **`PHD_M2`** @1190 | Old side (in bulge) |
| `PHD_M1` / `PHD_LT2` / `PHD_W2` | **`PHD_M2`** tail | Only on exclusive old segment |

**Reading (implemented):** `COMB_PHD_M2` = full `SPHD_M02` + `PHD_M2` exclusive
tail after ~1776. Sources omitted. Branch tips that sat on old M2 in the bulge
now meet the combined (new) geometry where SPHD covers the span.

### Combined tracks (SPHD = new; sources temporarily omitted)

Prep: `prepareTmlAlignments` → `combineSphdPhdRealigned` (`src/data/combineSphdPhd.ts`).  
Rule: take full **SPHD_*** sheet, append **PHD_*** controls with chainage beyond the
new tip (old exclusive tail). Omit both sources from the live network.

| Combined | From (new + old tail) | Span (approx) | Sources omitted |
| --- | --- | --- | --- |
| `COMB_PHD_W11` | `SPHD_W11` →ch 1250 + `PHD_W11` tail | 978→1978 (~1000 m) | `SPHD_W11`, `PHD_W11` |
| `COMB_PHD_W12` | `SPHD_W12` →ch 1250 + `PHD_W12` tail | 977→2095 (~1119 m) | `SPHD_W12`, `PHD_W12` |
| `COMB_PHD_M1` | `SPHD_M01` →ch 1775 + `PHD_M1` tail | 1234→1993 (~758 m) | `SPHD_M01`, `PHD_M1` |
| `COMB_PHD_M2` | `SPHD_M02` →ch 1776 + `PHD_M2` tail | 975→2204 (~1229 m) | `SPHD_M02`, `PHD_M2` |

Reconstruction residuals on combines: **~0**. Tip joins re-wire to `COMB_*`.

**Not yet combined:** E-corridor pairs (`PHD_E1_E3` / `SPHD_E05`, etc.).

### Not overlays (intentional)

- `PHD_E3A` / `PHD_E3B` — parallel to `E1_E3` at ~4 m, tip-wired (pockets)
- `SPHD_E05-TP` — trap point (protection), not a running join
- HHS-style ~4.25 m free POEs — parallel buffers
- W-road scissors / MX17 xovers — tip stubs on hosts (expected)

### Sheet radius-hand fix

`PHD_P3` last `PC` had `R` sign opposite the intended hand (tip PT sat ~6.8°
off `PHD_P1` through-tangent; start vs `PHD_P4A` was already 0°). Flipping only
that last arc clears end dH to 0° and wires `phd_p3_end` → `PHD_P1` (tip is
on the host centerline; ~0.4 m is along-track to the nearest sample, not a
lateral gap). Applied in CSV and durable via `sheetCorrections.ts` so
re-expand from source re-applies it.

### Remaining unwired body/far ends (expected or out-of-scope)

`TWW_EMG_SIDING` start, `A16_S1/S2` far tips, `EWL_KAT_SIDING` end,
`HHS_Launching_Track` / `HHS_Inspection_Track` far ends, `MOL_EAL_Connection`
end, `AUS_POCKET_TRACK` free POB/POE, `TMC_TT1` start, PHD LT/M/P free POBs,
`SPHD_PWS02` start.

## Separated package scope

`poc/tml-track-sim` loads `tml_alignment.csv`, reconstructs Up/Down, draws
vias, trims virtual-tangent tip stubs (main **and** via hosts), and auto-wires
scissors / tip joins with switches seated on sheet controls. Warnings for the
coincident corridor and large residuals show in the UI.

Tai Wai Depot fan (`TMC_*` / `New_TMC_*` beyond the kept TT links) remains
out of package. PHD / HHS / AUS yard topology is now switch-wired.
