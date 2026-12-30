import type { TrackNetwork } from "@tml/network/trackNetwork";
import * as THREE from "three";
import { FAMILY_COLOR, familyOf, xyToWorld } from "./world";

const SAMPLE_STEP_M = 4;

function downsampleSamples(
  samples: Array<{ x: number; y: number; z?: number }>,
  stepM: number,
): THREE.Vector3[] {
  if (samples.length < 2) return [];
  const elev = (p: { z?: number }) => (p.z ?? 0) + 0.02;
  const out: THREE.Vector3[] = [
    xyToWorld(samples[0].x, samples[0].y, elev(samples[0])),
  ];
  let acc = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    acc += Math.hypot(b.x - a.x, b.y - a.y);
    if (acc >= stepM || i === samples.length - 1) {
      out.push(xyToWorld(b.x, b.y, elev(b)));
      acc = 0;
    }
  }
  return out;
}

function ribbonGeometry(
  center: THREE.Vector3[],
  halfWidth: number,
): THREE.BufferGeometry | null {
  if (center.length < 2) return null;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < center.length; i++) {
    const p = center[i];
    const prev = center[Math.max(0, i - 1)];
    const next = center[Math.min(center.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = (-tz / len) * halfWidth;
    const nz = (tx / len) * halfWidth;
    positions.push(p.x + nx, p.y, p.z + nz);
    positions.push(p.x - nx, p.y, p.z - nz);
  }

  for (let i = 0; i < center.length - 1; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackMeshes(network: TrackNetwork): THREE.Group {
  const group = new THREE.Group();
  group.name = "tracks";

  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const matFor = (family: string) => {
    let m = mats.get(family);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: FAMILY_COLOR[family] ?? FAMILY_COLOR.Other,
        roughness: 0.85,
        metalness: 0.05,
        side: THREE.DoubleSide,
      });
      mats.set(family, m);
    }
    return m;
  };

  for (const id of network.trackOrder) {
    const track = network.tracks[id];
    if (!track) continue;
    const pts = downsampleSamples(track.samples, SAMPLE_STEP_M);
    // Ballast bed + colored center strip
    const ballast = ribbonGeometry(pts, 1.55);
    if (ballast) {
      const bed = new THREE.Mesh(
        ballast,
        new THREE.MeshStandardMaterial({
          color: 0x5a5650,
          roughness: 1,
          metalness: 0,
          side: THREE.DoubleSide,
        }),
      );
      bed.position.y = -0.02;
      bed.receiveShadow = true;
      group.add(bed);
    }
    const geo = ribbonGeometry(pts, 0.85);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, matFor(familyOf(id)));
    mesh.name = id;
    mesh.frustumCulled = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Thin dual rail lines (lighter than tubes for full network)
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      const nx = (-tz / len) * 0.72;
      const nz = (tx / len) * 0.72;
      left.push(p.x + nx, p.y + 0.05, p.z + nz);
      right.push(p.x - nx, p.y + 0.05, p.z - nz);
    }
    const railMat = new THREE.LineBasicMaterial({ color: 0xc0c6d0 });
    for (const arr of [left, right]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
      group.add(new THREE.Line(g, railMat));
    }
  }

  return group;
}

export function buildSwitchMarkers(network: TrackNetwork): {
  group: THREE.Group;
  byId: Map<string, THREE.Mesh>;
} {
  const group = new THREE.Group();
  group.name = "switches";
  const byId = new Map<string, THREE.Mesh>();
  const geo = new THREE.ConeGeometry(0.6, 1.6, 5);
  geo.translate(0, 0.8, 0);

  for (const sw of network.switches) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf5a524,
      emissive: 0x3a2808,
      roughness: 0.6,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const host = network.tracks[sw.trackId];
    const elev = host ? (host.poseAt(sw.chainage).z ?? 0) : 0;
    mesh.position.copy(xyToWorld(sw.x, sw.y, elev));
    mesh.userData.switchId = sw.id;
    mesh.name = sw.id;
    group.add(mesh);
    byId.set(sw.id, mesh);
  }

  return { group, byId };
}

export function syncSwitchMarkerColors(
  byId: Map<string, THREE.Mesh>,
  network: TrackNetwork,
  focusedId: string | null,
) {
  for (const [id, mesh] of byId) {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const pos = network.positions[id] ?? "normal";
    const focused = id === focusedId;
    if (focused) {
      mat.color.setHex(0x3d8bfd);
      mat.emissive.setHex(0x102848);
    } else if (pos === "reverse") {
      mat.color.setHex(0xf5a524);
      mat.emissive.setHex(0x3a2808);
    } else {
      mat.color.setHex(0x868e96);
      mat.emissive.setHex(0x111111);
    }
  }
}
