import type { Pose } from "@tml/geometry/types";
import * as THREE from "three";
import { headingToWorldForward, poseToWorld } from "./world";

const _look = new THREE.Vector3();

export interface TrainMeshOptions {
  /** Stripe / identity color (local default terracotta; remotes use other hues). */
  accent?: number;
  /** Body tint; remotes slightly cooler/dimmer. */
  body?: number;
  name?: string;
}

const REMOTE_PALETTE = [0x3d8bfd, 0x2f9e44, 0x9c36b5, 0xe67700, 0x0b7285];

export function remoteAccentForClient(clientId: string): number {
  let h = 0;
  for (let i = 0; i < clientId.length; i++) h = (h * 31 + clientId.charCodeAt(i)) >>> 0;
  return REMOTE_PALETTE[h % REMOTE_PALETTE.length];
}

export function createTrainMesh(opts: TrainMeshOptions = {}): THREE.Group {
  const group = new THREE.Group();
  group.name = opts.name ?? "train";

  const silver = new THREE.MeshStandardMaterial({
    color: opts.body ?? 0xe8ecf0,
    metalness: 0.55,
    roughness: 0.32,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: opts.accent ?? 0xc45c26,
    metalness: 0.35,
    roughness: 0.4,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x1a3048,
    metalness: 0.8,
    roughness: 0.15,
    transparent: true,
    opacity: 0.85,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x22262c,
    metalness: 0.4,
    roughness: 0.55,
  });

  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.45, 13.2), dark);
  frame.position.y = 0.55;
  frame.castShadow = true;
  group.add(frame);

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.85, 2.5, 12.4), silver);
  body.position.y = 2.0;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.35, 12.5), accent);
  stripe.position.y = 1.15;
  group.add(stripe);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.2, 1.8), silver);
  nose.position.set(0, 1.9, -6.6);
  nose.castShadow = true;
  group.add(nose);

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 1.1, 0.12),
    glass,
  );
  windshield.name = "windshield";
  windshield.position.set(0, 2.55, -7.45);
  group.add(windshield);

  for (const z of [-3.5, -1.2, 1.2, 3.5]) {
    for (const x of [-1.44, 1.44]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 1.6), glass);
      w.position.set(x, 2.35, z);
      group.add(w);
    }
  }

  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 8), dark);
  roof.position.y = 3.4;
  group.add(roof);

  for (const z of [-4.2, 4.2]) {
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 2.2), dark);
    bogie.position.set(0, 0.35, z);
    bogie.castShadow = true;
    group.add(bogie);
    for (const x of [-0.85, 0.85]) {
      for (const wz of [-0.55, 0.55]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.38, 0.38, 0.28, 16),
          dark,
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.38, z + wz);
        group.add(wheel);
      }
    }
  }

  const headlamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshStandardMaterial({
      color: 0xfff4cc,
      emissive: 0xffe08a,
      emissiveIntensity: 1.2,
    }),
  );
  headlamp.position.set(0, 1.35, -7.55);
  group.add(headlamp);

  // Just ahead of the windshield (z≈−7.45) so the nose/body don't fill the view.
  const cabAnchor = new THREE.Object3D();
  cabAnchor.name = "cabAnchor";
  cabAnchor.position.set(0, 2.65, -7.85);
  group.add(cabAnchor);

  const chaseAnchor = new THREE.Object3D();
  chaseAnchor.name = "chaseAnchor";
  chaseAnchor.position.set(0, 9.5, 22);
  group.add(chaseAnchor);

  return group;
}

const _targetQuat = new THREE.Quaternion();
const _fwd = new THREE.Vector3();

/**
 * Orient from sheet tangent × travel sense (not long look-ahead XY).
 * Yaw: lookAt on the horizontal forward, then +π (chase/cab −Z convention).
 * Pitch: local rotateX from VA grade — positive grade / +chainage → nose up;
 * reverse travel flips pitch so the nose follows the rail.
 * Roll: local rotateZ from cant (outer rail up in world). Pose.roll is
 * chainage-invariant; after the reverse yaw the local frame is flipped, so
 * apply roll * travelDir so the same world side stays high.
 */
export function syncTrainMesh(
  mesh: THREE.Group,
  pose: Pose,
  _lookPose: Pose,
  travelDir: 1 | -1 = 1,
  smooth = 1,
) {
  mesh.position.copy(poseToWorld(pose));

  // Horizontal yaw only — pitch applied as rotateX after (stable with world up).
  _fwd.copy(headingToWorldForward(pose.heading, travelDir, 0));
  _look.copy(mesh.position).addScaledVector(_fwd, -10);
  mesh.up.set(0, 1, 0);
  mesh.lookAt(_look);
  mesh.rotateY(Math.PI);

  // After π, local −Z is travel forward. +rotateX tips −Z toward +Y (nose up).
  const pitch = (pose.pitch ?? 0) * travelDir;
  if (Math.abs(pitch) > 1e-6) mesh.rotateX(pitch);

  // Outer-up in world: flip local roll when travel yaw is reversed.
  const roll = (pose.roll ?? 0) * travelDir;
  if (Math.abs(roll) > 1e-6) mesh.rotateZ(roll);

  if (smooth < 1 && mesh.userData.orientInit) {
    _targetQuat.copy(mesh.quaternion);
    mesh.quaternion.copy(mesh.userData.prevQuat as THREE.Quaternion);
    mesh.quaternion.slerp(_targetQuat, smooth);
  }
  if (!mesh.userData.prevQuat) {
    mesh.userData.prevQuat = new THREE.Quaternion();
  }
  (mesh.userData.prevQuat as THREE.Quaternion).copy(mesh.quaternion);
  mesh.userData.orientInit = true;
}

/** Travel sense along chainage from signed speed (no dead-zone flip at tip hops). */
export function travelDirFromSpeed(
  speed: number,
  throttle = 0,
  fallback: 1 | -1 = 1,
): 1 | -1 {
  if (speed > 1e-4) return 1;
  if (speed < -1e-4) return -1;
  if (throttle < 0) return -1;
  if (throttle > 0) return 1;
  return fallback;
}
