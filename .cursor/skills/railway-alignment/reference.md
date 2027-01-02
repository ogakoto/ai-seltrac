# Railway alignment — reference

## Frog angle and BV radii

\[
\theta = \arctan(1/n)
\]

| n | θ (°) approx |
| --- | ---: |
| 8 | 7.125 |
| 9 | 6.340 |
| 12 | 4.764 |

**BV8 / 1:8 radii**

| Value | Source |
| --- | --- |
| 184.012 m | Network Rail / modern BV8 catalog (prefer for metric sheets) |
| ~184.4 m | \(R \approx G/(1-\cos\theta)\), \(G=1.435\) m |
| 186.84 m | REA B8 natural = 613 ft × 0.3048 |

British **N** on the frog is sometimes measured on the angle bisector; continental
**1:n** is often \(\tan\theta = 1/n\). For triage, **~7.15°** still flags 1:8-family.

## Simple curve through PI

Given deflection \(\theta\) (direction change of ahead vs back tangent) and \(R\):

| Quantity | Formula |
| --- | --- |
| Tangent length T | \(R \tan(\theta/2)\) |
| Arc length L | \(R\,\theta\) (radians) |
| Path shorten vs PI | \(2T - L\) |

**PC** = PI − T·û_back; **PT** = PI + T·û_ahead.  
Centre: from PC, perpendicular to back tangent toward the inside of the turn, distance R.

Room check: back and ahead tangent segments must each be longer than T.

## Tip extend to fillet (switch)

Tip at PI, on one of the two tangents:

- That tangent is tangent to the circle at **PC** (back) or **PT** (ahead).
- Move tip along the tangent by ~T to that point.
- Expect sep ≈ 0, dH ≈ 0 vs host at that control.

After sense-normalize, sheet “end” may become network “start” — match by **coordinates /
note**, not only tip which.

## Kernel pair kinds (typical)

| Pair | Element |
| --- | --- |
| PC→PT (also PC→CS, SC→PT, CC…) | Arc; prefer sheet circle centre for start tangent |
| TS→SC / CS→ST | Clothoid entry/exit |
| CS→SC | Compound spiral |
| else (incl. PT→PI, PI→POE) | Straight |

Near-coincident splices (mm chords): do not invent heading from chord; use sheet
tangents when present.

## Diagnosis cheatsheet

| Observation | Check |
| --- | --- |
| Tip dH ~7.15°, sep~0 | Turnout frog / PI; not necessarily bad R-hand |
| Tip dH large after PC→PT | Chord used as start tangent; or wrong R sign |
| Overlay coincide POB→POE | Omit stub; stitching drops host controls |
| Parallel tips ~4–8 m | Free ends / stabling stubs, often not joins |
| Plan sep, dH 0, mains | Plan-stacked corridor — elev from VA; **not** a tip join |
| VA PVT elev ≫ parabola | Likely pasted elev; fix elev or use PVI–PVI regrade |
| VA grade 10× off elev | Typo (e.g. −0.86 vs −0.086) |
| Tiny A, huge R, large dS | Ill-conditioned intersection — check PVI on both grade lines |

## Vertical curve (parabola)

Grades \(g_1,g_2\) in **percent**, radius \(R\) on PVI, length PVC→PVT:

\[
A = |g_2 - g_1|,\quad L \approx \frac{|R|\,A}{100}
\]

Elev from PVC (\(x = s - s_{\mathrm{PVC}}\)):

\[
z(x) = z_{\mathrm{PVC}} + \frac{g_1}{100}x + \frac{g_2-g_1}{200\,L}x^2
\]

**PVI–PVI regrade:** mid grade from two PVI elevs/chainages; rebuild PVC/PVT
with sheet \(R\) and \(L=|R|A/100\) (symmetric limbs). Hold as-built level on
existing stations when design datum differs by cm.

## Cant / superelevation (TML HA)

Sheet **Cant** is applied cant in **millimetres** (unsigned). Gauge
\(G = 1.435\,\mathrm{m}\).

\[
\phi = \atantwo(c_{\mathrm{m}}, G) \approx \frac{c_{\mathrm{mm}}}{1000\,G}
\quad\text{(small-angle OK for display)}
\]

**Outer rail up / inner datum:** inner rail at VA \(z\); outer at \(z + c\);
track centreline at \(z + c/2\); bank into curve with \(\mathrm{sign}(\kappa)\).

| Element | Cant model |
| --- | --- |
| TS→SC | \(0 \rightarrow C\) |
| Arc | constant \(C\) |
| CS→SC (compound mid, no SS) | \(C_1 \rightarrow C_2\) |
| CS→ST | \(C \rightarrow 0\) |
| SS | \(C = 0\) and \(\kappa = 0\) at join |
| CC, \(C_L = C_R\) | hold \(C\) |
| Named run-out (drawing) | linear on stated chainage interval |

Abrupt = ΔC across a joint with no spiral/run-out to absorb it. Walk:
`.local/cant_spiral_exceptions.md`. **PHD_W1:** hold 25 mm CS@238.59–SC@253.59;
run-out 20→0 from CC@2619.70 to PT@2631.82.

## Correction layering

1. `omitLegacyAlignments` — drop names/prefixes  
2. `sheetCorrections` — R-hand, PI fillets, tip extends (+ future cant holds/run-outs)  
3. `normalizeNonMainlineToMainSense` — reverse opposed vias  
4. `combineSphdPhdRealigned` — overlays + throat trims  
5. Network tip stubs / via-via snaps / through-continuity joins  
6. VA CSV walk fixes + `applyVerticalElevationToNetwork`  
7. Cant profile from HA + drawing notes → `cantKnots` / roll (when wired)  

Keep corrections **idempotent** and **noted** (string notes on points / ANALYSIS).
