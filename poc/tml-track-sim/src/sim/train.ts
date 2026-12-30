import { clamp } from "../geometry/math";
import {
  isTransferActive,
  type TrackNetwork,
  type Transfer,
} from "../network/trackNetwork";

export interface TrainState {
  trackId: string;
  chainage: number;
  /** m/s along track; sign = travel sense (+ = increasing chainage). */
  speed: number;
  throttle: number; // -1..1
}

const MAX_SPEED = 22; // ~80 km/h
const ACCEL = 1.2; // m/s²
const BRAKE = 2.4;
const DRAG = 0.015;

/** Comfort-ish speed from curvature (rough v = sqrt(a/|κ|)). */
function curveSpeedLimit(kappa: number): number {
  if (Math.abs(kappa) < 1e-6) return MAX_SPEED;
  const aLat = 0.65; // m/s² lateral comfort
  return Math.min(MAX_SPEED, Math.sqrt(aLat / Math.abs(kappa)));
}

export function createTrain(
  network: TrackNetwork,
  trackId = "TML_Down",
): TrainState {
  const track = network.tracks[trackId] ?? network.tracks[network.trackOrder[0]];
  return {
    trackId: track.name,
    // Sit just after POB so the start-split gate (sMin+1) can reverse on first move.
    chainage: track.sMin + 0.25,
    speed: 0,
    throttle: 0,
  };
}

function crossed(
  from: number,
  to: number,
  gate: number,
  dir: 1 | -1,
): boolean {
  if (dir > 0) return from < gate && to >= gate;
  return from > gate && to <= gate;
}

function applyTransfers(
  network: TrackNetwork,
  train: TrainState,
  prevS: number,
  nextS: number,
): TrainState {
  let trackId = train.trackId;
  let chainage = nextS;
  let speed = train.speed;
  let fromS = prevS;

  for (let hop = 0; hop < 3; hop++) {
    const dir: 1 | -1 =
      chainage > fromS ? 1 : chainage < fromS ? -1 : speed >= 0 ? 1 : -1;

    const candidates = network.transfers.filter(
      (t) =>
        t.fromTrack === trackId &&
        t.fromDir === dir &&
        isTransferActive(network, t) &&
        crossed(fromS, chainage, t.fromS, t.fromDir),
    );
    if (!candidates.length) break;

    candidates.sort((a, b) => Number(!!a.unconditional) - Number(!!b.unconditional));
    const t: Transfer = candidates[0];
    if (!network.tracks[t.toTrack]) break;

    const speedMag = Math.abs(speed);
    trackId = t.toTrack;
    fromS = t.toS;
    // Land a few cm past the gate; keep enough |speed| that clients'
    // travelDir from sign(speed) stays stable (avoid ±0.01 dead-zone flips).
    chainage = t.toS + t.toDir * 0.05;
    speed = t.toDir * Math.max(speedMag, 0.15);
  }

  return { ...train, trackId, chainage, speed };
}

export function stepTrain(
  train: TrainState,
  network: TrackNetwork,
  dt: number,
): TrainState {
  const track = network.tracks[train.trackId];
  if (!track) return train;

  const pose = track.poseAt(train.chainage);
  const limit = curveSpeedLimit(pose.kappa);

  let accel = 0;
  if (train.throttle > 0) {
    accel = ACCEL * train.throttle;
  } else if (train.throttle < 0) {
    accel = BRAKE * train.throttle;
  }
  accel -= DRAG * train.speed;

  let speed = train.speed + accel * dt;
  if (Math.abs(speed) > limit) {
    speed =
      Math.sign(speed) *
      lerpAbs(Math.abs(speed), limit, clamp(dt * 2, 0, 1));
  }
  speed = clamp(speed, -MAX_SPEED, MAX_SPEED);

  const prevS = train.chainage;
  const proposed = prevS + speed * dt;
  let next = applyTransfers(
    network,
    { ...train, speed },
    prevS,
    proposed,
  );

  const cur = network.tracks[next.trackId];
  if (!cur) return train;

  if (next.chainage < cur.sMin) {
    next = { ...next, chainage: cur.sMin, speed: Math.max(0, next.speed) };
  } else if (next.chainage > cur.sMax) {
    next = { ...next, chainage: cur.sMax, speed: Math.min(0, next.speed) };
  }

  return next;
}

function lerpAbs(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
