---
name: railway-alignment
description: >-
  Reconstruct, validate, and correct railway horizontal and vertical alignments
  from sheet control points (POB/PC/PT/PI/POE, PVC/PVI/PVT, spirals, EQN), tip
  joins, turnouts (BV8/1:n), yard/depot networks, cant/superelevation, and 3D
  elev/roll wiring. Use when working on track / vertical alignment CSVs,
  tml-track-sim, tml-drive-3d, non-tangent joins, PI fillets, switches, VA
  grade/elev conflicts, cant smoothness, SPHD/PHD combines, or Tai Wai / TMC /
  PHD / HHS yard geometry.
---

# Railway alignment worker

Domain skill for sheet-based **horizontal** alignments → reconstructable
geometry → switch-wired networks, plus **vertical** profiles → elev on poses /
3D. Prefer **measure → inventory → walk with user → correct** over silent
auto-fixes.

## Proprietary data (hard)

Alignment CSVs (horizontal **and** vertical), geometry dumps, and `ANALYSIS.md`
are **proprietary**.

- OK: private repo, local POC, filenames / structure / non-sensitive diffs
- Not OK: public publish, quoting coordinates/chainages/elevations/sheet
  contents outside the authorized workspace, training use, or sharing beyond
  project access
- Public builds: stub or exclude proprietary CSV; do not embed `?raw` data

## Mental model

1. **Sheet (HA)** = ordered control points per named alignment (HK1980 N/E,
   chainage).
2. **Kernel** = consecutive pairs → straight / arc (PC–PT…) / clothoid (TS–SC…).
3. **Network** = tip snaps + scissors → switches; through-tangent preferred.
4. **Corrections** = parse-time omits, sense normalize, realign combines, then
   explicit sheet corrections (radius hand, PI→curve, tip extends).
5. **Sheet (VA)** = PVC/PVI/PVT (+ POB/POE/EQN) with elev, grade %, radius;
   same continuous chainage via EQN as HA. Join by **alignment name**.
6. **Elev in sim** = VA profile on mains → `pose.z` / `pitch`; vias inherit tip
   levels from connected hosts.

Do not invent geometry the sheet does not support. When the sheet is incomplete
(e.g. POB→POE only at a frog angle), say so and propose a sheet-faithful fix.

## Control-point vocabulary

| Type | Role |
| --- | --- |
| `POB` / `POE` | Begin / end of alignment |
| `PC` / `PT` | Start / end of circular curve (radius on `PC`) |
| `PI` | Intersection of two **tangents** (kink if left as-is) |
| `TS`/`SC`/`CS`/`ST` | Entry/exit spiral (clothoid) |
| `SS` / `CC` | Spiral–spiral / curve–curve compound |
| `EQNBK` / `EQNAHD` | Equation of chainage; remap to continuous stationing |

### Vertical (VA)

| Type | Role |
| --- | --- |
| `POB` / `POE` | Begin / end of profile |
| `PVC` / `PVT` | Start / end of vertical curve (grades on PVC/PVT) |
| `PVI` | Intersection of back/ahead **grade** tangents (radius / K on PVI) |
| `EQNBK` / `EQNAHD` | Same continuous-station remap as HA |

**Grades** in this export are **percent**. Parabola:  
\(L \approx |R|·A/100\) with \(A = |g_2 - g_1|\) (percent).  
Orphan PVI with a grade but no R between PVT and next PVC = **uncurved grade
break** (accept unless user says otherwise).

**Radius sign (this project, HA):** negative = right-hand / CW in sheet convention.

**PI vs turnout:** a `PI` is two tangents at angle θ. A turnout diverge is usually
toe ~tangent to through → `PC`→`PT` → straight at frog angle. Same θ often means
**1:n** frog: \(θ = \arctan(1/n)\) (e.g. **1:8 → ~7.15°**).

### Cant (HA sheet)

HA CSV **Cant** column (after Radius): applied cant in **mm**, **unsigned**
(curve hand stays in signed R / κ). Sheet usually labels full cant on **SC**
(and sometimes **CC**); **TS/CS/ST** blank. Gauge **G = 1.435 m**.

**TML application:** raise the **outer** rail; **inner** rail is the low-rail
datum (VA elev = inner when both are wired). Roll
\(\phi = \mathrm{atan}(c_{\mathrm{m}}/G)\), bank into curve with \(\mathrm{sign}(\kappa)\).
Centreline sits at inner \(z + c/2\). Roll does **not** flip with travel sense.

**Smoothness (locked — no sudden ΔC):**

| Geometry | Cant along element |
| --- | --- |
| `TS→SC` | linear 0 → C |
| Circular arc | constant C |
| Compound mid `CS→SC` (same-hand, no tangent / no SS) | linear C₁ → C₂ (hold if equal) |
| `CS→ST` | linear C → 0 |
| `SS` (typically reverse) | κ = 0 **and** cant = 0 at SS |
| `CC` with same cant both sides | hold — **normal**, no extra transition |
| Documented short run-out (e.g. CC→PT note) | linear C → 0 on that station interval |
| Undocumented ΔC with no spiral / run-out | **abrupt** — walk with user |

Do not invent fake ramp lengths. Walk report: `.local/cant_spiral_exceptions.md`.
**PHD_W1** drawing notes: hold 25 mm on CS@238.59–SC@253.59; CC@2619.70 C=20 →
PT@2631.82 C=0 run-out (sheet R +1600; drawing “−1600” = hand wording).

## Turnouts (BV8 / 1:n)

- **BV8** ≈ British **1:8** product family (flat-bottom vertical), not “both roads
  curved” (Bogenweiche). Through road often straight; diverge has the curve.
- Catalog radius commonly **184.012 m** (NR BV8). Older REA **B8** quotes
  **613 ft ≈ 186.84 m**. Prefer the metric catalog value when sheets use it.
- Theoretical SG check: \(R \approx G / (1-\cos θ)\) with \(G=1.435\),
  \(θ=\arctan(1/8)\) → ~184.4 m (catalog is slightly tightened).

### PI → BV fillet (same alignment)

When a sheet `PI` should become a circular curve of radius \(R\):

\[
T = R\tan(\theta/2),\quad L = R\,\theta
\]

- Place `PC` on back tangent, `T` before PI; `PT` on ahead tangent, \(L\) after `PC`
- Remove `PI`; shift following chainages by \(L-2T\) (~cm)
- Sheet R sign from turn hand (CW → negative here)

### Tip that sat on the old PI → switch

If another alignment’s tip coincides with the PI (same N/E):

1. That tip lies on one PI tangent.
2. That tangent touches the fillet at **`PC` or `PT`** (pick by collinearity).
3. **Extend/move** the tip along the tangent to that tangency (~\(T\) metres).
4. Expect **0 m / 0°** tip↔host snap and a wired switch.

Do not leave the tip at the PI after filleting — it sits off the curve.

## Non-tangent join triage

When tip sits on host in plan but heading differs:

| Signature | Likely meaning | Action |
| --- | --- | --- |
| dH ≈ **7.15°**, sep ≈ 0 | BV8 / 1:8 frog or PI kink | Inventory; fillet/extend or accept as turnout geometry |
| dH ≈ 0, sep small | Through-tangent OK or plan-stacked (VA) | Wire through; elev is separate (do not treat as join) |
| Odd angle / large sep | Sense, radius hand, stub, or missing overlay | Probe sheet; fix with user |
| Overlay stub POB→POE on host body | Not a realign | **Omit**, do not `stitchNewOverOld` |

**Never auto-flip radius hands** without sheet review. Keep a dated follow-up list
(`.local/*.md` + ANALYSIS notes) and walk items with the user.

## Vertical alignment workflow

```
parse VA CSV (+ EQN) → remap if HA was MOS-reversed
    → validate vs HA continuous span/EQN
    → walk fails with user (sheet lookup: prefix + chainage + original)
    → correct CSV / HA typo → re-validate → apply elev to network → 3D
```

### Validate

`npx tsx scripts/validate_vertical_alignment.mjs`  
→ `.local/va_validation.md` + `.local/va_issue_walk.md`

Checks: name join to HA mains, span coverage, EQN match, PVC→PVI→PVT sequence,
PVI on grade lines (not ill-conditioned intersection when \(A\) tiny),  
\(L\) vs \(|R|A/100\), inter-curve grade continuity.  
**Do not quote elev/chainage in chat outside the workspace** — use the walk file.

### Common VA conflict classes

| Class | Meaning | Typical fix (with user) |
| --- | --- | --- |
| PVT elev vs parabola | Copied elev / wrong cell | Correct elev (or ch) to match grades + R |
| Grade 10× typo | e.g. −0.86 vs −0.086 | Fix grade label |
| Sheet grade vs elev-derived | Label ≠ Δz/Δs | Prefer elev-derived / PVI–PVI grade |
| As-built vs design datum | Level station 22.02 vs design 22.00 | Hold as-built on platform; regrade mid-tangent |
| Orphan PVI | Uncurved grade break | Accept |
| Tiny-A large-R “tangent fail” | Validator noise | Check PVI on both grade lines; ignore dS |

### PVI–PVI regrade (preferred when grades disagree with elevs)

1. Hold two successive **PVIs** (chainage + elev) and sheet **R**.
2. Mid grade \(g = (z_B - z_A)/(s_B - s_A) × 100\).
3. Keep inbound grade into A and outbound after B.
4. Rebuild PVC/PVT with \(L = |R|A/100\), symmetric about each PVI.
5. Probe: `scripts/probe_va_pvi_regrade.mjs [name] [chA] [chB]`.

### Sim elev wiring (`tml-track-sim` / `tml-drive-3d`)

- `parseVerticalAlignmentCsv` → `buildVerticalProfile` →  
  `applyVerticalElevationToNetwork` (mains from VA; vias inherit tip z).
- Live: `loadLive` imports both CSVs; prebuild writes `elevKnots` into  
  `.local/tml_network.json`.
- `Pose.z` / `pitch`; drive-3d ribbons + train use elev. 2D plan stays plan-only.
- Through-trim: if a VA donor loses a tip stub onto a
  `THROUGH_CONTINUITY_PAIRS` host, paint that truncated VA onto the host
  along the coincident corridor (pass sheet alignments into
  `applyVerticalElevationToNetwork`).
- Public/stub: no VA CSV in bundle.

### Cant workflow (when implementing / validating)

```
parse HA Cant (mm) → build cant profile from spirals/arcs (rules above)
    → named holds/run-outs (drawing notes) → validate abrupt ΔC
    → pose.cantMm / roll → 3D bank (outer up) + HUD
```

Walk: refresh `.local/cant_spiral_exceptions.md`. Code: `cantMm` on controls,
`cantProfile` / `cantKnots` hydrate, drive-3d roll + HUD; validate via
`scripts/validate_cant.mjs`.

## Workflow (this repo / similar POCs)

```
parse HA CSV → omit legacy → sheetCorrections → sense-normalize → combines
    → build network → apply VA elev → inventory tips → UI / 3D check
    → iterate corrections (+ cant smoothness when touching roll)
```

### Typical agent loop

1. **Reproduce** with prepare + network (or project scripts); note track/switch counts.
2. **Inventory** before fixing: angled joins, free tips, overlays; VA walk if elev.
3. **Classify** with user (omit / park `New_*` / fillet / extend / combine / defer).
4. **Correct** in `sheetCorrections` or VA/HA CSV — reversible, noted.
5. **Verify** residuals (~0), tip sep/dH, switch on control; VA `fail=0`; UI / 3D.
6. **Document** briefly in ANALYSIS (no proprietary dumps in chat outside workspace).

### Omit patterns that recur

- Legacy MOS `*_X`, never-built provisions
- Old corridor when SPHD/new realign supersedes (until combined)
- Coincident POB→POE stubs on an existing road (not stitchable overlays)
- Parked families: `New_TMC_*`, `TMC_*_TMC###` IP stubs — until user asks

### Combines

Realign overlays (e.g. SPHD over PHD): stitch new + old tail → `COMB_*`; omit
sources. Validate first (stub ≠ overlay). Shared throats: trim branches, keep host.

## Project map (`poc/tml-track-sim`)

| Path | Role |
| --- | --- |
| `src/data/tml_alignment.csv` | Horizontal sheet (**Cant** mm on SC/CC) |
| `src/data/tml_vertical_alignment.csv` | Vertical sheet (mains) |
| `src/data/parseAlignmentCsv.ts` | HA parse + EQN + omit + corrections |
| `.local/cant_spiral_exceptions.md` | Cant smoothness walk (abrupt ΔC) |
| `src/data/parseVerticalAlignmentCsv.ts` | VA parse + EQN |
| `src/data/applyVerticalElevation.ts` | Profiles → network `z` / knots |
| `src/data/omitLegacyAlignments.ts` | Exact + prefix omits |
| `src/data/sheetCorrections.ts` | R-hand, PI fillets, tip extends |
| `src/data/normalizeViaSense.ts` | MOS→TML reverse / ±R |
| `src/data/combineSphdPhd.ts` | SPHD/PHD combines + throat trim |
| `src/geometry/alignment.ts` | HA reconstruct kernel |
| `src/geometry/verticalProfile.ts` | VA parabola / elevAt |
| `src/network/trackNetwork.ts` | Tips, trims, switches |
| `scripts/validate_vertical_alignment.mjs` | VA vs HA + walk report |
| `scripts/probe_va_issue.mjs` / `probe_va_pvi_regrade.mjs` | VA probes |
| `scripts/expand_from_source.mjs` | Expand HA CSV (`--include-depot`) |
| `scripts/list_tmc_nontangent.mjs` | TMC tip follow-ups |
| `scripts/list_tangent_kinks.mjs` | Same-align + cross-track angled |
| `scripts/prebuild_network.mjs` | Network JSON incl. elevKnots |
| `.local/` | Inventories + `tml_network.json` (gitignored ok) |

`poc/tml-drive-3d`: consumes `@tml` + prebuilt/live network; track/train use
`pose.z` / `pitch`.

Regen inventories after omits/corrections. Prefer `npx tsx scripts/….mjs` over
huge `tsx -e` one-liners on Windows.
## Incomplete geometry → simulation-grade fit (future / other projects)

When turnout detail or control points are **missing**, do not only “make it
join in the game.” Aim for a **continuous, fair alignment** suitable for
train simulation (curvature, heading, and joins that a real P-way design
would accept).

Principles:

1. **Preserve what is known** — surveyed tips, fixed mains, frog angle / R from
   standards (e.g. BV8 R=184.012), chainage anchors. Fit only free segments.
2. **Prefer standard elements** — straights, circular arcs, clothoids; avoid
   polyline kinks and ad-hoc bezier unless the product explicitly allows them.
3. **Through-tangent at switches** (toe) unless the sheet is clearly frog-side
   only; then model diverge as PC→PT→frog straight at \(\arctan(1/n)\).
4. **Best-fit objectively** — minimise plan residual + heading residual at
   ties; report max error, curvature discontinuities, and any G0/G1/G2 breaks.
5. **Beauty = fairness** — smooth κ transitions (clothoid where speed/comfort
   matters); no unnecessary reverse curves; shared throats trimmed to one host.
6. **Propose, then lock** — show fit vs constraints; let the user accept before
   writing corrections. Keep a before/after residual table.
7. **Simulation checks** — tip sep/dH, seat on controls, monotonic chainage,
   no overlapping hosts, runnable path through every wired switch.

When data is sparse, state assumptions (R, n, lead, which road is through)
explicitly in the fit note.

## Communication habits

- Lead with verdict and counts; keep proprietary numbers inside the workspace.
- Prefer tables of **names / kinds / dH / sep**, not coordinate dumps in chat.
- Park work explicitly when asked (“aside”, “ignore New_ first”).
- UI check: legend highlight + zoom; confirm switch seat on sheet control.

## Additional resources

- Turnout / PI math detail: [reference.md](reference.md)
