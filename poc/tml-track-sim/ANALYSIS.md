# TML alignment analysis

Source: `C:\Users\Timo\OneDrive\test_alignment.csv` (2132 rows, 196 named
alignments). Separated package keeps `TML_Up` / `TML_Down` plus vias whose tips
lie near the mains (`src/data/tml_alignment.csv`).

## Inventory

| Alignment | Geom pts | Continuous chainage | EQN seams |
| --- | ---: | --- | ---: |
| `TML_Up` | 446 | 81177 → 140195 | 17 (S3→S2→S→U→Ua→U1…→U11) |
| `TML_Down` | 486 | 81172 → 140225 | 17 (N3→N2→N→D→Da→D1…→D11) |

Plus ~190 yards / sidings / pockets / xovers (TMC, PHD, HHS, station scissors,
MOL–EAL connection, etc.).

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
- `TMC_TT1` end (~92734) ↔ Down — plan sep ≈ 1.8 m, dH 0° (not same level)

Other tight plan approach (confirm with VA if needed):

- Up 136150…136158 ↔ Down 136173…136181 — plan sep ≈ 0.20 m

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
| `TMC_TT1` end (~92734) | Plan sep ~1.8 m, dH 0° vs Down | **Different vertical level** — not a join; plan proximity only |
| `TWW_EMG_SIDING` end | 1.25 m off, dH 4.1° | Position (+ diverge); not chord bug |

Depot / PHD / New_TMC internals that sit 10–25 m off the main still join via
intermediate roads — out of the ≤2 m set on purpose.

## Intentional near-coincident splices (OK)

On both mains, sub-mm `PT→PC` and `ST→TS` pairs mark radius / spiral changes at
the same station. After the heading-preserve fix they reconstruct cleanly.

## Separated package scope

`poc/tml-track-sim` loads `tml_alignment.csv`, reconstructs Up/Down, draws nearby
vias, and auto-wires scissors whose tips snap onto **opposite** mains within 2 m.
Warnings for the coincident corridor and large residuals show in the UI.

Full yard topology (TMC fan, PHD throat) is **not** fully switch-wired yet —
display-only until join gaps above are resolved.
