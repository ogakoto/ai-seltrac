import type { AlignmentModel } from "../geometry/alignment";
import { clamp } from "../geometry/math";

export interface TrainState {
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

export function createTrain(alignment: AlignmentModel): TrainState {
  return {
    chainage: alignment.sMin + 5,
    speed: 0,
    throttle: 0,
  };
}

export function stepTrain(
  train: TrainState,
  alignment: AlignmentModel,
  dt: number,
): TrainState {
  const pose = alignment.poseAt(train.chainage);
  const limit = curveSpeedLimit(pose.kappa);

  let accel = 0;
  if (train.throttle > 0) {
    accel = ACCEL * train.throttle;
  } else if (train.throttle < 0) {
    accel = BRAKE * train.throttle; // negative
  }
  accel -= DRAG * train.speed;

  let speed = train.speed + accel * dt;
  // Soft speed limit from curvature
  if (Math.abs(speed) > limit) {
    speed = Math.sign(speed) * lerpAbs(Math.abs(speed), limit, clamp(dt * 2, 0, 1));
  }
  speed = clamp(speed, -MAX_SPEED, MAX_SPEED);

  let chainage = train.chainage + speed * dt;
  if (chainage <= alignment.sMin) {
    chainage = alignment.sMin;
    speed = Math.max(0, speed);
  }
  if (chainage >= alignment.sMax) {
    chainage = alignment.sMax;
    speed = Math.min(0, speed);
  }

  return { ...train, chainage, speed };
}

function lerpAbs(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
