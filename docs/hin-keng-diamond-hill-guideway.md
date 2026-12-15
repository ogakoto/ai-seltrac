# Hin Keng and Diamond Hill logical guideway

One Vehicle Control Center sector covering two stations on a double track. The graph is logical only: edges carry a length in metres, and a position is an edge id plus an offset from that edge's From node. There are no coordinates.

This is an invented simplification named for Hin Keng and Diamond Hill on Tuen Ma Line. It is not a survey, not an interlocking diagram, and not a copy of any railway drawing. Lengths and speeds are round sandbox numbers.

## Guideway direction

Chainage increases from the Tai Wai side of the slice (low) through Hin Keng, then Diamond Hill, to the Kai Tak side (high). Those names only fix the direction of the model.

`GD0` is increasing chainage. `GD1` is decreasing chainage.

Every running edge, on both `TK-UP` and `TK-DN`, is stored so From → To is `GD0`. `role` is `running` and `alignment` is `gd0`. A train commanded `GD0` moves toward the To node (offset increases). A train commanded `GD1` moves toward the From node.

A scissor is two directed crossing edges, one for `GD0` and one for `GD1`. Each edge joins the same two toes, and From → To is the only way that GD may take it. Traversing a scissor changes track and keeps the commanded GD. There is no single undirected crossover a scan can walk into the opposite GD. A path that leaves a scissor onto the reversed chainage sense, or that names the other GD's crossing, is `DirectionReversed` and is not a granted route.

## Graph

```
GD0 (increasing chainage) →

Low, Tai Wai side                                                         High, Kai Tak side

TK-UP
N-LO-UP → appr → PF-HK-UP → throat → SW-HK-UP → mid → PF-DIH-UP → throat → SW-DIH-UP → dep → N-HI-UP
                                  \                                      /
                         E-XO-HK-GD0 ↓  E-XO-HK-GD1 ↑       E-XO-DIH-GD0 ↑  E-XO-DIH-GD1 ↓
                                  /                                      \
TK-DN
N-LO-DN → appr → PF-HK-DN → throat → SW-HK-DN → mid → PF-DIH-DN → throat → SW-DIH-DN → dep → N-HI-DN
```

Arrows on running edges are From → To, which is GD0 on both tracks. Each scissor arrow is one directed crossing: `GD0` one way, `GD1` the other. Neither crossing is walked backwards.

| Edge | From | To | Length | Speed | Track | Role | Alignment |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `E-UP-HK-APPR` | `N-LO-UP` | `N-UP-HK-PF-W` | 150 m | 22 m/s | `TK-UP` | running | gd0 |
| `E-UP-HK-PF` | `N-UP-HK-PF-W` | `N-UP-HK-PF-E` | 210 m | 18 m/s | `TK-UP` | running | gd0 |
| `E-UP-HK-THROAT` | `N-UP-HK-PF-E` | `N-SW-HK-UP` | 60 m | 18 m/s | `TK-UP` | running | gd0 |
| `E-UP-MID` | `N-SW-HK-UP` | `N-UP-DIH-PF-W` | 200 m | 22 m/s | `TK-UP` | running | gd0 |
| `E-UP-DIH-PF` | `N-UP-DIH-PF-W` | `N-UP-DIH-PF-E` | 210 m | 18 m/s | `TK-UP` | running | gd0 |
| `E-UP-DIH-THROAT` | `N-UP-DIH-PF-E` | `N-SW-DIH-UP` | 60 m | 18 m/s | `TK-UP` | running | gd0 |
| `E-UP-DIH-DEP` | `N-SW-DIH-UP` | `N-HI-UP` | 120 m | 22 m/s | `TK-UP` | running | gd0 |
| `E-DN-HK-APPR` | `N-LO-DN` | `N-DN-HK-PF-W` | 150 m | 22 m/s | `TK-DN` | running | gd0 |
| `E-DN-HK-PF` | `N-DN-HK-PF-W` | `N-DN-HK-PF-E` | 210 m | 18 m/s | `TK-DN` | running | gd0 |
| `E-DN-HK-THROAT` | `N-DN-HK-PF-E` | `N-SW-HK-DN` | 60 m | 18 m/s | `TK-DN` | running | gd0 |
| `E-DN-MID` | `N-SW-HK-DN` | `N-DN-DIH-PF-W` | 200 m | 22 m/s | `TK-DN` | running | gd0 |
| `E-DN-DIH-PF` | `N-DN-DIH-PF-W` | `N-DN-DIH-PF-E` | 210 m | 18 m/s | `TK-DN` | running | gd0 |
| `E-DN-DIH-THROAT` | `N-DN-DIH-PF-E` | `N-SW-DIH-DN` | 60 m | 18 m/s | `TK-DN` | running | gd0 |
| `E-DN-DIH-DEP` | `N-SW-DIH-DN` | `N-HI-DN` | 120 m | 22 m/s | `TK-DN` | running | gd0 |
| `E-XO-HK-GD0` | `N-SW-HK-UP` | `N-SW-HK-DN` | 45 m | 14 m/s | `TK-XO-HK` | crossing | gd0 |
| `E-XO-HK-GD1` | `N-SW-HK-DN` | `N-SW-HK-UP` | 45 m | 14 m/s | `TK-XO-HK` | crossing | gd1 |
| `E-XO-DIH-GD0` | `N-SW-DIH-DN` | `N-SW-DIH-UP` | 45 m | 14 m/s | `TK-XO-DIH` | crossing | gd0 |
| `E-XO-DIH-GD1` | `N-SW-DIH-UP` | `N-SW-DIH-DN` | 45 m | 14 m/s | `TK-XO-DIH` | crossing | gd1 |

Down-line edges use the same From → To sense as the up line. They are not stored in the usual down-direction of traffic.

Platforms occupy the whole platform edge:

| Platform | Station | Track | Edge |
| --- | --- | --- | --- |
| `PF-HK-UP` Hin Keng Platform 1 | Hin Keng | `TK-UP` | `E-UP-HK-PF` |
| `PF-HK-DN` Hin Keng Platform 2 | Hin Keng | `TK-DN` | `E-DN-HK-PF` |
| `PF-DIH-UP` Diamond Hill Platform 1 | Diamond Hill | `TK-UP` | `E-UP-DIH-PF` |
| `PF-DIH-DN` Diamond Hill Platform 2 | Diamond Hill | `TK-DN` | `E-DN-DIH-PF` |

The lower nominal speed on platform and throat edges is the civil cap used by the scan.

## Scissor crossovers

Two scissors, one at each station's high-chainage throat. Not a diamond, and not one undirected diagonal. Each scissor is a pair of directed crossings between the same toes. Reverse on a switch selects the crossing whose alignment is the commanded GD. The other crossing is not connected.

| Scissor | Throat | GD0 edge | GD1 edge |
| --- | --- | --- | --- |
| `XO-HK` | Hin Keng, high chainage | `E-XO-HK-GD0` `TK-UP` → `TK-DN` | `E-XO-HK-GD1` `TK-DN` → `TK-UP` |
| `XO-DIH` | Diamond Hill, high chainage | `E-XO-DIH-GD0` `TK-DN` → `TK-UP` | `E-XO-DIH-GD1` `TK-UP` → `TK-DN` |

| Switch | Toe | Common | Normal | GD0 reverse | GD1 reverse | Diverging cap |
| --- | --- | --- | --- | --- | --- | --- |
| `SW-HK-UP` | `N-SW-HK-UP` | `E-UP-HK-THROAT` | `E-UP-MID` | `E-XO-HK-GD0` | `E-XO-HK-GD1` | 8 m/s |
| `SW-HK-DN` | `N-SW-HK-DN` | `E-DN-MID` | `E-DN-HK-THROAT` | `E-XO-HK-GD0` | `E-XO-HK-GD1` | 8 m/s |
| `SW-DIH-DN` | `N-SW-DIH-DN` | `E-DN-DIH-THROAT` | `E-DN-DIH-DEP` | `E-XO-DIH-GD0` | `E-XO-DIH-GD1` | 8 m/s |
| `SW-DIH-UP` | `N-SW-DIH-UP` | `E-UP-DIH-DEP` | `E-UP-DIH-THROAT` | `E-XO-DIH-GD0` | `E-XO-DIH-GD1` | 8 m/s |

A locked position connects the common leg to the selected leg for that GD. Normal ignores GD. Reverse uses `gd0ReverseEdgeId` or `gd1ReverseEdgeId`. The other legs are not connected. A missing position is not set.

`GD0` through `XO-HK`, both Hin Keng switches reverse:

`E-UP-HK-PF` → `E-UP-HK-THROAT` → `E-XO-HK-GD0` → `E-DN-MID` → `E-DN-DIH-PF`

The train leaves Hin Keng Platform 1 and reaches Diamond Hill Platform 2 still in `GD0`.

`GD1` through the same scissor uses the other crossing, not the reverse of `E-XO-HK-GD0`:

`E-DN-DIH-PF` → `E-DN-MID` → `E-XO-HK-GD1` → `E-UP-HK-THROAT` → `E-UP-HK-PF`

That returns Diamond Hill Platform 2 to Hin Keng Platform 1 still in `GD1`. Continuing from `E-XO-HK-GD0` onto `E-DN-HK-THROAT`, or naming `E-XO-HK-GD1` under a `GD0` command, is a U-turn and is not a route.

`GD0` through `XO-DIH`, both Diamond Hill switches reverse:

`E-DN-DIH-PF` → `E-DN-DIH-THROAT` → `E-XO-DIH-GD0` → `E-UP-DIH-DEP`

That leaves Diamond Hill on `TK-UP`, still in `GD0`. `GD1` uses `E-XO-DIH-GD1` from `E-UP-DIH-DEP` back onto `E-DN-DIH-THROAT`.

## Sector and devices

`VCC-HK-DIH` owns every edge. Boundary nodes are `N-LO-UP`, `N-HI-UP`, `N-LO-DN`, and `N-HI-DN`. `overlaps` is empty. The scan does not enter an edge this sector does not own.

Each edge has one track circuit, one axle-counter section, and one virtual block, using the edge id with the `E-` prefix replaced (`TC-UP-HK-PF`, `AC-UP-HK-PF`, `VB-UP-HK-PF`, and the same for the other edges, including `TC-XO-HK-GD0` and `TC-XO-DIH-GD1`). The two crossings of a scissor share the axle-counter heads at the two toes.

Each node has one axle-counter head (`ACH-` plus the node id without `N-`). A section lists the heads at its two ends. A head on a shared boundary is listed by both sections. These are ids only. The scan does not read live track-circuit or axle-counter state. Virtual blocks are not the resolution of this scan.

## Movement authority

`MovementAuthorityScan.Scan` takes the guideway, a train set, route locks, and an explicit commanded GD (`GD0` or `GD1`). It scans only in that direction.

The subject's facing must match the command. A mismatch ends at the front with `WrongDirection`. The lock's path is an ordered list of edge ids. Sense is not stored on the lock. On a running edge, `GD0` travels From → To and `GD1` travels To → From. On a crossing edge the only sense is From → To, and only when `alignment` is the commanded GD. The other scissor edge is a different route.

It stops at the first of:

| Reason | When |
| --- | --- |
| `NoRoute` | The subject has no lock, or the lock never mentions the occupied edge |
| `WrongDirection` | Facing and commanded GD differ |
| `DirectionReversed` | The next edge is reachable only by flipping GD, or it is the other GD's crossing |
| `SwitchNotSet` | The next edge meets the current one at a toe, and the locked position does not connect them |
| `PathDiscontinuous` | The next owned edge does not meet the current edge |
| `SectorBoundary` | The next edge is not owned by the subject's sector |
| `TrainAhead` | Another train's occupancy lies on the path ahead, inside the margin below |
| `EndOfLock` | The locked path is exhausted |

Another train occupies only its current edge. On a running edge, facing `GD0` occupies from `max(0, front − length)` to the front (toward To). Facing `GD1` occupies from the front to `min(edge length, front + length)` (toward From). On a crossing edge the front is toward To when facing matches that edge's GD. The authority ends 25 m before the nearest occupied point strictly ahead. The subject's own train is not an obstruction.

Civil speed is the edge nominal, also capped by a switch diverging speed on its reverse edge when that switch is locked reverse. `DecelerationMps2` is 1.0. At distance `d` from the front, with authority length `L`:

`permitted(d) = min(civil(d), sqrt(2 * 1.0 * (L − d)))`, and `permitted(L) = 0`.

`d` uses the half-open civil segment `[start, end)`. Every granted segment is labelled with the commanded GD, including a scissor crossing. A crossing's civil speed is also capped by the diverging speed when the switch is locked reverse.

A straight `GD0` run of `TK-UP` from the low boundary to the high boundary, both up switches normal, is 150 + 210 + 60 + 200 + 210 + 60 + 120 = 1010 m and ends on `E-UP-DIH-DEP` at 120 m. The same edges reversed, commanded `GD1`, end on `E-UP-HK-APPR` at 0 m. `TK-DN` matches those lengths.

## Out of scope

No messaging bus, telegrams, live interlocking, temporary speed restrictions, sensor simulation, or cab client. The overlap list is empty. A scissor does not turn a train back. `E-XO-HK` and `E-XO-DIH` are not edges.
