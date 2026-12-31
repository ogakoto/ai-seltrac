# TML alignment analysis

Source: full `test_alignment.csv` (expanded from a revised sheet that includes
`SPHD_PWS01` and the Tai Wai Depot fan). Package `src/data/tml_alignment.csv`
holds mains + vias after parse-time omits (**187** named alignments in CSV /
fewer after SPHD/PHD combine). Legacy `*_X` still omitted. Rebuild:
`npx tsx scripts/expand_from_source.mjs <path-to-full.csv> --include-depot --write`
(omit `--include-depot` to skip plain `TMC_*` again; `New_TMC_*` always omitted).

Prep pipeline: `prepareTmlAlignments` → parse (`omitLegacyAlignments` +
`sheetCorrections`) → `normalizeNonMainlineToMainSense` →
`combineSphdPhdRealigned` (incl. shared-throat trim on W11/W12).

Live network (with depot, after BV8 PI/tip fillets): **141** tracks,
**225** switches, **161** tip joins (127 via↔via), **54** stub trims,
**0** off-control seats. Angled-join inventory:
`npx tsx scripts/list_tangent_kinks.mjs` → `.local/angled_tangent_joins.md`
(also `list_tmc_nontangent.mjs`, `list_followups.mjs`,
`analyze_phd_overlays.mjs`).

## Inventory

| Alignment | Geom pts | Continuous chainage | EQN seams |
| --- | ---: | --- | ---: |
| `TML_Up` | 446 | 81177 → 140195 | 17 (S3→S2→S→U→Ua→U1…→U11) |
| `TML_Down` | 486 | 81172 → 140225 | 17 (N3→N2→N→D→Da→D1…→D11) |

Plus non-mainline vias in package (station scissors, pockets, PHD/HHS/AUS yards,
MOL–EAL connection, **Tai Wai Depot** plain `TMC_*` fan (`New_TMC_*` parked),
`SPHD_PWS01/02`, `COMB_PHD_*`).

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

Dropped at parse time (`omitLegacyAlignments` in `src/data/omitLegacyAlignments.ts`);
re-expand from source also strips these names from the package CSV:

| Alignment | Reason |
| --- | --- |
| `TMC_TT1_X`, `TMC_TT2_X` | Legacy MOS Rail TT; superseded by realigned `TMC_TT*` |
| `HIK_XOVER_A_X`, `HIK_XOVER_B_X` | Provisioned only since day one; never built |
| `PHD_E1_E3`, `PHD_E3A`, `PHD_E3B`, `PHD_E5T` | Old E-corridor (+ pockets); ignore in favour of `SPHD_E*` (esp. `SPHD_E05`) until/unless combined like `COMB_PHD_*` |
| `SPHD_P4A` | Coincident POB→POE stub (~83 m) on start of `PHD_P4A` — not a realign overlay; **do not** `stitchNewOverOld` (would drop `PHD_P4A`’s `PC@2030` R=203 and break the first arc) |
| `SPHD_P03` | Coincident POB→POE stub (~33.5 m) on mid-body `PHD_P3` (~2422–2456); keep `PHD_P3`. `SPHD_PWS02` end rewires to `PHD_P3` |
| `New_TMC_*` (all) | Tai Wai Depot realign overlays — **park** (plain `TMC_*` BV8 walk done first) |
| `TMC_*_TMC###` (e.g. `…_TMC113`) | Sheet IP / short connector stubs — **park** with `New_TMC_*` |

## Cross-alignment joins (via tip → main)

Historical recheck after chord-bisector + sheet-tangent fixes: tips within 2 m
of a main → **108**; **OK=98**, remaining issues **10**. Current live network
has **0** wired tip offset/bearing gaps after omits, combines, and throat trim.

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

Tai Wai Depot plain `TMC_*` is **loaded**; `New_TMC_*` is omitted for now.
Depot ~**7.15°** tip / PI kinks were **BV8 turnouts** (not radius-hand bugs) —
filleted at parse time; see **Tai Wai Depot (BV8)** below.
PHD / HHS / SPHD / AUS yards remain tip-wired via intermediate roads.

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

Package includes HHS stabling / cleaning / inspection, `AUS_POCKET_TRACK`,
PHD W/M/P/LT throat, SPHD E/PWS*, and `COMB_PHD_*` (W11/W12/M1/M2).
`SPHD_PWS01` was missing from an older OneDrive export; added from a revised
full sheet via `expand_from_source.mjs`.

`AUS_POCKET_TRACK_C1–C4` tip-join the parent `AUS_POCKET_TRACK`. HHS stabling
fan wires at diverge PCs; free **POE**s sit ~4.25 m from neighbouring sidings
(parallel buffer — not joins).

Unused vias far from every kept track are dropped from the display network;
vias near **any** kept track (not only mains) are retained so parallel yard
roads such as `SPHD_PWS01` stay visible beside `SPHD_PWS02`.

## Follow-up inventory (live network)

Re-check after E-corridor / stub omits, PWS01 add + radius fix, `SPHD_P03`
omit, COMB west-throat trim, and Tai Wai **BV8** PI/tip fillets:

| Check | Count |
| --- | ---: |
| Wired joins with residual offset / bearing (sep>0.05 m or dH>0.5°) | **0** |
| Near tips not wired (sep≤5 m) | **1** (`SPHD_E05-TP` end — trap point) |
| Soft tip stubs after trim (≥8 m) | **0** |
| Via↔via tips near but unwired | **0** |
| Nonsensical body overlays (≥50% of shorter, run≥40 m) | **0** (see XOVER_3 note) |

### Study: `TMC_TT_XOVER_3` ↔ `TMC_TT2` (overlap flag)

Script: `npx tsx scripts/study_tmc_tt_xover3.mjs`

| | |
| --- | --- |
| Role | Scissors **TT2 → TT1** (not a duplicate road) |
| Controls | `POB@0` → `PC@104.24` (R=490) → `PT@139.22` |
| Start | On `TMC_TT2` `PT@92194` (sep 0, dH 0°) — wired `tmc_tt_xover_3_start` |
| End | On `TMC_TT1` (~sep 0.05 m) — wired `tmc_tt_xover_3_end` |
| On TT2 | **~0–52.5 m** fully coincident (virtual tangent) |
| Leave | Gradual; by `PC@104` already ~3 m off TT2; end ~4.3 m from TT2 |

**Applied (option A):** sheet tip XY (normalized `POB`, sheet `POE`) moved to
`TMC_TT2` `PC@92238.201` — **chainage unchanged**. Start now seats on that PC
(0 cm / 0°); switch `tmc_tt_xover_3_start` → `TT2@92238.20:PC`.  
`POB→PC` chord ≈60 m vs Δch 104 m (ratio ~0.58) — accepted XY-only tradeoff.
Durable via `sheetCorrections` `TIP_XY_MOVES`.

### Accepted (not defects)

| Item | Tip | Notes |
| --- | --- | --- |
| `TMC_TT1` end | `POE` | Lower than main — **VA later**; do not wire |
| `CIO_POCKET_TRACK` start | `POB` | Real free tip |
| `TIS_Pocket_Track` end | `POE` | Real free tip |
| `SPHD_E05-TP` end | `PT` | **Trap point** for protection — not a running join to `SPHD_E05` (sep~0.36 m, dH~3.4°) |
| HHS stabling `*Siding_*` ends | `POE` | Parallel free ends (~4.25 m centres) |
| `SPHD_PWS01` / `SPHD_PWS02` starts | `POB` | Parallel ~4 m centres (shared start chainage); not a join |
| `PHD_SZ` end / `PHD_EW1` end / LT/M/P free POBs | | Yard free tips / buffer ends |
| MX17 xover bodies on `PHD_W*` | | ~26–28 m tip-stub overlap on host — expected |

### Open / residual geometry

| Item | Notes |
| --- | --- |
| `COMB_PHD_M2` `POE→PC` @~1849 | Reconstruction residual ~**0.94 m** at SPHD→PHD seam |
| `COMB_PHD_M1` `POE→PC` @~1855 | Seam residual ~**0.14 m** |

No missing switches among `COMB_PHD_*` tips after throat trim (see below).

## PHD old / new overlays (plan)

Script: `npx tsx scripts/analyze_phd_overlays.mjs`
PHD sheets mix pre-TML and realigned geometry.

### Resolved — omitted or combined

| Pair / item | Resolution |
| --- | --- |
| `PHD_E1_E3` ↔ `SPHD_E05` (~8 m mid offset) | **`PHD_E1_E3` omitted**; keep `SPHD_E05` |
| `PHD_E3A` / `PHD_E3B` / `PHD_E5T` | **Omitted** with old E-corridor |
| `SPHD_E03` ↔ `PHD_E1_E3` body coincident | Host gone; `SPHD_E03` remains as tip-wired pocket on `SPHD_E05` |
| `XPHD01` ↔ `PHD_E1_E3` | Host gone; `XPHD01` tip-joins `SPHD_E05` / Down |
| `SPHD_P4A` ↔ `PHD_P4A` | **`SPHD_P4A` omitted**; keep `PHD_P4A` (combine stitch unsafe — see omit table) |
| `SPHD_P03` ↔ `PHD_P3` | **`SPHD_P03` omitted**; keep `PHD_P3` |
| `PHD_M2` ↔ `SPHD_M02` | Combined as `COMB_PHD_M2` |
| `PHD_M1` ↔ `SPHD_M01` | Combined as `COMB_PHD_M1` |
| `PHD_W11/W12` ↔ `SPHD_W11/W12` | Combined as `COMB_PHD_W11` / `COMB_PHD_W12` |

### Study: `PHD_M2` ↔ `SPHD_M02` (SPHD = new, incomplete replace)

Script: `npx tsx scripts/study_phd_m2_sphd_m02.mjs`

| | `PHD_M2` (old / longer) | `SPHD_M02` (new / shorter) |
| --- | ---: | ---: |
| Span | 974.8 → 2203.6 (**1229 m**) | 974.8 → 1775.9 (**801 m**) |
| Start | same `PC@974.8` | same |
| End | `PT@2203.6` → **`PHD_W2`** | `POE@1775.9` → **back onto `PHD_M2`** (sep ~0.3 m) |

Along `PHD_M2` chainage:

| Zone | M2 ch | Length | Relation |
| --- | --- | ---: | --- |
| Shared throat | 975–1143 | ~168 m | Coincident (sep ≤0.6 m) |
| **Realign bulge** | 1157–1319 | ~162 m | Lateral **~2→8→2 m**; new uses R=−180, old R=−200 |
| Shared again | 1331–1777 | ~446 m | Coincident; `SPHD_M02` ends here |
| **Old-only tail** | 1789–2204 | ~**415 m** | `SPHD_M02` gone — still needed for yard east |

**Reading (implemented):** `COMB_PHD_M2` = full `SPHD_M02` + `PHD_M2` exclusive
tail after ~1776. Sources omitted.

### Combined tracks (SPHD = new; sources omitted)

Prep: `combineSphdPhdRealigned` (`src/data/combineSphdPhd.ts`).
Rule: take full **SPHD_*** sheet, append **PHD_*** controls with chainage beyond
the new tip (old exclusive tail). Omit both sources from the live network.

| Combined | From (new + old tail) | Live span (approx) | Sources omitted |
| --- | --- | --- | --- |
| `COMB_PHD_M2` | `SPHD_M02` →ch 1776 + `PHD_M2` tail | 975→2204 (~1229 m) | `SPHD_M02`, `PHD_M2` |
| `COMB_PHD_M1` | `SPHD_M01` →ch 1775 + `PHD_M1` tail | 1234→1993 (~758 m) | `SPHD_M01`, `PHD_M1` |
| `COMB_PHD_W11` | `SPHD_W11` →ch 1250 + `PHD_W11` tail | **1124→1978** (~854 m) after throat trim | `SPHD_W11`, `PHD_W11` |
| `COMB_PHD_W12` | `SPHD_W12` →ch 1250 + `PHD_W12` tail | **1157→2095** (~938 m) after throat trim | `SPHD_W12`, `PHD_W12` |

#### Shared west throat — keep M2, trim W11/W12

After combine, `COMB_PHD_M2` / `W11` / `W12` shared a coincident west approach
(~160–200 m, sep ≤0.75 m). That triple-drew one throat centerline.

**Implemented** (`COMB_SHARED_THROAT_TRIMS` / `trimBranchStartOffHost`): keep the
throat on **`COMB_PHD_M2`**; truncate W11/W12 starts at the first control that
begins leaving M2 (`PC@1124.42` / `PC@1157.43`).

Post-trim pairwise coincidence among COMB roads is tip-only (~17–19 m). Wiring:

| Tip | Host |
| --- | --- |
| `COMB_PHD_W11` / `W12` start | `COMB_PHD_M2` |
| `COMB_PHD_W11` end | `COMB_PHD_W12` |
| `COMB_PHD_W12` end | `PHD_W8` |
| `COMB_PHD_M1` start/end | `COMB_PHD_M2` |
| `COMB_PHD_M2` start | `PHD_W5` |
| `COMB_PHD_M2` end | `PHD_W2` |

E-corridor was **not** combined: old `PHD_E*` omitted instead (see omit table).

### Not overlays (intentional)

- `SPHD_E05-TP` — trap point (protection), not a running join
- HHS-style ~4.25 m free POEs — parallel buffers
- `SPHD_PWS01` ↔ `SPHD_PWS02` — parallel PW sidings (~1.5–4 m); PWS01 end wires to PWS02 after radius fix; starts stay free
- W-road scissors / MX17 xovers — tip stubs on hosts (expected)

### Sheet corrections (`sheetCorrections.ts` + `bv8TipFillet.ts`)

Applied at parse (not baked into package CSV — re-run on every load).

**Radius-hand**

| Alignment | Fix | Effect |
| --- | --- | --- |
| `PHD_P3` last `PC@2461` | R −203.277 → **+203.277** | Tip PT bearing vs `PHD_P1` cleared; wires `phd_p3_end` → `PHD_P1` |
| `SPHD_PWS01` last `PC@2386.66` | R +203.277 → **−203.277** | End tip vs `SPHD_PWS02` cleared (~0 m / 0°); wires `sphd_pws01_end` → `SPHD_PWS02` |

**BV8 PI → curve** (θ ≈ arctan(1/8) ≈ 7.15°, catalog **R = 184.012 m**)

| Alignment | Fix | Effect |
| --- | --- | --- |
| `TMC_Stabling_Track_1` PI (~31023) | PI → PC/PT BV fillet | Same-alignment kink cleared; `TMC_Wheel_Lathe_Track` tip extended onto tangency |
| `TMC_Shunt_Neck_Track` PI (~31019) | PI → PC/PT BV fillet | Same-alignment kink cleared |

**BV8 tip fillets** (`BV8_TIP_FILLET_JOINS` in `bv8TipFillet.ts`)

Frog-angle tips (dH ≈ 7.15°) on a through host → toe `PC`/`PT` on the host
tangent, diverge route beyond. **19** depot joins (stabling fan, shunt neck,
PW sidings, RMT/HL, `TMC_XOVER_1/2`). Start tips rebuild toe-first; end tips
keep orientation (`body → PC@heel → PT@toe`) so dual-ended xovers stay intact.
**Not applied:** `SPHD_E05-TP` (trap / catch point — intentional diverge).

### Remaining unwired body/far ends (expected or out-of-scope)

`TWW_EMG_SIDING` start, `A16_S1/S2` far tips, `EWL_KAT_SIDING` end,
`HHS_Launching_Track` / `HHS_Inspection_Track` far ends, `MOL_EAL_Connection`
end, `AUS_POCKET_TRACK` free POB/POE, `TMC_TT1` start/end, PHD LT/M/P free POBs,
`PHD_P4` / `PHD_P4A` free starts, `SPHD_PWS01` / `SPHD_PWS02` free starts.

## Tai Wai Depot (BV8)

Plain `TMC_*` loaded; `New_TMC_*` and `TMC_*_TMC###` IP stubs omitted at
parse (parked). Legacy `TMC_TT*_X` still omitted.

**Reading (implemented):** sheet ~7.15° PI / tip kinks are **BV8 (1:8)**
turnouts — through tangent + diverge at frog angle — not MOS radius-hand bugs.
Catalog R **184.012 m** (not older REA B8 186.84 m). Skill:
`.cursor/skills/railway-alignment/`.

| Class | Resolution |
| --- | --- |
| Same-alignment PI (`TMC_Stabling_Track_1`, `TMC_Shunt_Neck_Track`) | `PI_CURVE_FILLETS` → PC/PT; Wheel Lathe tip extended to tangency |
| Cross-track tip dH ≈ 7.15° (**19** joins) | `BV8_TIP_FILLET_JOINS` → through-tangent toe; all wire ~0 m / 0° |
| Parallel ~4.25 m stubs / free ends / VA | Accepted — not joins |
| `New_TMC_*` overlays | Still **parked** |

Angled inventory after fillets (`list_tangent_kinks.mjs`):

| Metric | Count |
| --- | ---: |
| Same-alignment PI / tangent kinks | **0** |
| Cross-track angled (dH ≥ 0.5°) | **1** — `SPHD_E05-TP` trap only |

Older TMC non-tangent dump (`.local/tmc_nontangent_joins.md`) predates BV8
fillets; prefer `angled_tangent_joins.md` for current state.

## Vertical alignment (mains)

Private sheet: `src/data/tml_vertical_alignment.csv` (PVC/PVI/PVT + EQN;
**TML_Up** / **TML_Down** only — yards have no VA yet). Same proprietary
rules as the horizontal CSV; excluded from public builds (`src/data/*.csv`,
`VITE_TML_DATA=stub`).

```
npx tsx scripts/validate_vertical_alignment.mjs
```

→ `.local/va_validation.md` (detail) + `.local/va_issue_walk.md` (sheet
lookup: alignment / prefix / chainage / original). Helpers:
`probe_va_issue.mjs`, `probe_va_pvi_regrade.mjs`, `probe_va_orphans.mjs`.

### Current validation (after walk)

| Severity | Count | Notes |
| --- | ---: | --- |
| **fail** | **0** | Hard conflicts cleared |
| warn | 49 | See breakdown |
| info | 27 | spans, EQN match, near-parallel flats, residuals |

Warn breakdown: `straight_grade_vs_elev` ×38 (mostly millipercent /
rounding on long straights); `orphan_pvi` ×4 (uncurved grade breaks —
accepted); `mid_curve_eqn` ×3 (EQN between PVI and PVT — keep one curve);
`L_vs_R_A` ×2 (Da); `grade_jump_between_curves` ×1; `pvi_tangent_conflict`
×1 (Da ~97905 — still open).

**Join / structure:** VA continuous spans match HA 100% on both mains; all
VA geom stations in HA domain; grades are percent; Up/Down EQN match after
HA `TML_Down` last `EQNBK` prefix **U11 → D11**.

### Walk fixes applied (source-confirmed)

In `tml_vertical_alignment.csv` unless noted:

- Da PVT ch+elev; D3 PVT ch+elev; D1 crest grade −0.86→−0.086; Up U PVC elev;
  Down D approach −2.8→−2.759 (elev-derived); D1 mid-tangent **2.833→2.883%**
  (PVI–PVI regrade, R held)
- HA: `tml_alignment.csv` Down EQNBK **U11→D11**

**New works / as-built (ch ≳ EQN U11/D11 ~137634):** station at-grade held
at **as-built 22.02** (design had 22.00). Mid-tangent from PVI→PVI, rebuild
PVC/PVT with sheet R (`L=|R|A/100`):

- Up: PVI 137798.189 (22.02) → 137939.3857 → g ≈ **−0.9562%** (R=−5000)
- Down: PVI 137798.1345 (22.02, R=−5500) → 137939.2756 → g ≈ **−0.9431%**

**Validator:** `pvi_tangent_conflict` uses elev residuals of PVI on each
sheet-grade line (through PVC/PVT). Intersection chainage ignored for tiny
\(|g_2-g_1|\) (large-R flats) — former false fails.

**In sim:** `applyVerticalElevationToNetwork` stamps `z`/`pitch` on poses and
`elevKnots` for hydrate (`loadLive` + `prebuild_network`). Drive-3d track
ribbons and train follow elev/pitch; 2D plan view stays plan-only. Grade
physics (speed on slope) not wired yet.

## Separated package scope

`poc/tml-track-sim` loads `tml_alignment.csv` through `prepareTmlAlignments`,
reconstructs Up/Down, draws vias, trims virtual-tangent tip stubs (main **and**
via hosts), trims COMB shared throats, and auto-wires scissors / tip joins with
switches seated on sheet controls. Plan UI: clickable track legend highlights
alignments for review. Warnings for the coincident Up/Down corridor and large
residuals show in the UI.

Tai Wai Depot plain `TMC_*` is in-package with BV8 PI/tip fillets
(`New_TMC_*` parked). PHD / HHS / AUS yard topology is switch-wired.
Only remaining angled near tip in the live inventory is `SPHD_E05-TP` (trap).
