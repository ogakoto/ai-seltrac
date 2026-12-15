# Hin Keng logical guideway

Phase 0 sandbox for one Vehicle Control Center sector. The graph is logical only: edges carry a length in metres, and a position is an edge id, an offset from that edge's From node, and a sense. There are no coordinates.

This is an invented double-track station plus one crossover, named for Hin Keng on Tuen Ma Line so later slices have a stable place to attach. It is not a survey, not an interlocking diagram, and not a copy of any railway drawing. Lengths and speeds are round sandbox numbers.

## Orientation

West is the Tai Wai side of the slice. East is the Diamond Hill side. Those names only fix the direction of the model.

| Track | Id | Normal running |
| --- | --- | --- |
| Up | `TK-UP` | West to east, toward the Diamond Hill side |
| Down | `TK-DN` | East to west, toward the Tai Wai side |
| Crossover | `TK-XO` | `N-SW-UP` to `N-SW-DN` |

`With` travels from an edge's From node toward its To node (offset increases). `Against` travels the other way. Down-line edges are stored in the normal running direction, so a down train in normal service uses `With`.

## Graph

```
West (Tai Wai side)                                              East (Diamond Hill side)

TK-UP, normal running →
N-W-UP → E-UP-WEST → N-UP-PF-W → E-UP-PF → N-UP-PF-E → E-UP-THROAT → N-SW-UP → E-UP-EAST → N-E-UP
         150 m                    Platform 1, 210 m          60 m                 120 m
                                                                              \
                                                                               E-XO, 45 m
                                                                              /
N-W-DN ← E-DN-WEST ← N-DN-PF-W ← E-DN-PF ← N-DN-PF-E ← E-DN-THROAT ← N-SW-DN ← E-DN-EAST ← N-E-DN
         150 m                    Platform 2, 210 m          60 m                 120 m
TK-DN, normal running ←
```

Arrows are the canonical From → To direction of each edge.

| Edge | From | To | Length | Nominal speed | Track |
| --- | --- | --- | --- | --- | --- |
| `E-UP-WEST` | `N-W-UP` | `N-UP-PF-W` | 150 m | 22 m/s | `TK-UP` |
| `E-UP-PF` | `N-UP-PF-W` | `N-UP-PF-E` | 210 m | 18 m/s | `TK-UP` |
| `E-UP-THROAT` | `N-UP-PF-E` | `N-SW-UP` | 60 m | 18 m/s | `TK-UP` |
| `E-UP-EAST` | `N-SW-UP` | `N-E-UP` | 120 m | 22 m/s | `TK-UP` |
| `E-XO` | `N-SW-UP` | `N-SW-DN` | 45 m | 14 m/s | `TK-XO` |
| `E-DN-EAST` | `N-E-DN` | `N-SW-DN` | 120 m | 22 m/s | `TK-DN` |
| `E-DN-THROAT` | `N-SW-DN` | `N-DN-PF-E` | 60 m | 18 m/s | `TK-DN` |
| `E-DN-PF` | `N-DN-PF-E` | `N-DN-PF-W` | 210 m | 18 m/s | `TK-DN` |
| `E-DN-WEST` | `N-DN-PF-W` | `N-W-DN` | 150 m | 22 m/s | `TK-DN` |

Platform 1 (`PF-UP`) is the whole of `E-UP-PF`. Platform 2 (`PF-DN`) is the whole of `E-DN-PF`. The lower nominal speed on platform and throat edges is the civil cap used by the scan. It is not a separate platform-speed rule.

## Crossover and switches

One crossover, `XO-E`, at the east throat. Both switches must be reverse for a path to use `E-XO`.

| Switch | Toe | Common | Normal | Reverse | Diverging cap |
| --- | --- | --- | --- | --- | --- |
| `SW-E-UP` | `N-SW-UP` | `E-UP-THROAT` | `E-UP-EAST` | `E-XO` | 8 m/s |
| `SW-E-DN` | `N-SW-DN` | `E-DN-THROAT` | `E-DN-EAST` | `E-XO` | 8 m/s |

A locked position connects the common leg to the selected leg in either direction. The other leg is not connected. A missing position is treated as not set.

A turnback from up to down, both switches reverse, is:

`E-UP-THROAT` With → `E-XO` With → `E-DN-THROAT` With → `E-DN-PF` With.

`With` on the down throat travels from the switch toward Platform 2, which is westbound.

## Sector

`VCC-HK` owns every edge in this slice. Its boundary nodes are `N-W-UP`, `N-E-UP`, `N-E-DN`, and `N-W-DN`. `overlaps` is empty: there is no neighbour sector yet. The schema still has an overlap list so a later sector can name shared edges without a new document shape.

The movement-authority scan does not run past an edge this sector does not own. An unknown edge id is treated the same way.

## Devices

Each edge has one track circuit, one axle-counter section, and one virtual block, using the same suffix as the edge (`TC-UP-PF`, `AC-UP-PF`, `VB-UP-PF`, and so on, including `TC-XO` / `AC-XO` / `VB-XO`).

Each node has one axle-counter head (`ACH-W-UP` on `N-W-UP`, `ACH-SW-UP` on `N-SW-UP`, and the same pattern for the other nodes). A section lists the heads at its edge endpoints. A head on a shared boundary is listed by both sections. Heads are ids only. This slice does not count axles or publish occupancy.

Virtual blocks are ids for a later quantised scan. This stub walks edge offsets and does not snap to blocks.

These ids are topology. Nothing in this library reads live track-circuit or axle-counter state.

## Movement authority stub

`MovementAuthorityScan.Scan` takes the guideway, a train set, and route locks. It returns the authority end (edge, offset, reason, distance from the subject front) and a speed profile.

A route lock is an ordered list of directed edges plus the switch positions that lock holds. Locks are an input. They are not stored in the guideway file.

The scan uses the single lock whose train id is the subject. It starts at the first path step whose edge and sense match the subject front, then walks forward only.

It stops at the first of:

| Reason | When |
| --- | --- |
| `NoRoute` | The subject has no lock, or the lock never mentions the occupied edge |
| `WrongDirection` | The lock mentions the edge only in the other sense |
| `SwitchNotSet` | The next edge meets the current one at a toe, and the locked position does not connect them |
| `PathDiscontinuous` | The next owned edge does not meet the current edge |
| `SectorBoundary` | The next edge is not owned by the subject's sector |
| `TrainAhead` | Another train's occupancy lies on the locked path ahead, after the margin below |
| `EndOfLock` | The locked path is exhausted |

Switch checks are fail-closed. The scan does not look behind the train, and it does not rewind a train that is already on a leg.

### Trains ahead

Another train occupies only its current edge:

- `With`: from `max(0, front − length)` to the front
- `Against`: from the front to `min(edge length, front + length)`

Any length that does not fit on that edge is ignored. The authority ends `TrainAheadMarginM` (25 m) before the nearest occupied point strictly ahead on the locked path. If that point is closer than 25 m, the authority length is 0. The subject's own train is not an obstruction. A train off the locked path is ignored.

### Speed profile

Civil speed on an edge is its nominal speed. If the edge is the reverse leg of a switch and that switch is locked reverse, the civil speed is also capped by the switch's diverging speed. On `E-XO` the nominal is 14 m/s and the diverging cap is 8 m/s, so a reverse lock yields 8 m/s.

`DecelerationMps2` is 1.0 m/s². At distance `d` from the front, with authority length `L`:

`permitted(d) = min(civil(d), sqrt(2 * 1.0 * (L − d)))`, and `permitted(L) = 0`.

`d` uses the half-open civil segment `[start, end)`. The point where two segments meet takes the speed of the segment that starts there. `SpeedProfile` samples the permitted speed at each segment start and at the authority end. Between samples the limit follows the formula above, not a straight line between points.

Worked straight route: a train on `E-UP-WEST` at offset 50 m, heading `With`, locked over the up line to `E-UP-EAST` with `SW-E-UP` normal and no other train. The authority ends at `E-UP-EAST` offset 120 m, reason `EndOfLock`, distance `(150 − 50) + 210 + 60 + 120 = 490` m. The front speed is the west-edge civil cap, 22 m/s, because `sqrt(2 * 490)` is higher.

The same inputs always produce the same result. There is no clock and no random source.

## Out of scope

No messaging bus, telegrams, live interlocking, temporary speed restrictions, sensor simulation, or cab client. Overlap scanning, sector handoff, and flank locks are not implemented; the overlap list on `VCC-HK` is empty. Waypoint coordinates stay out of the schema on purpose.
