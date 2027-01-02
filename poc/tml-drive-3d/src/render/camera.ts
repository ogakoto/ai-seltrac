import * as THREE from "three";

export type CameraMode = "chase" | "cab";

const _desired = new THREE.Vector3();
const _target = new THREE.Vector3();
const _ahead = new THREE.Vector3();
const _fwd = new THREE.Vector3(0, 0, -1);

export function updateDriveCamera(
  camera: THREE.PerspectiveCamera,
  train: THREE.Group,
  mode: CameraMode,
  snap = false,
) {
  const lerp = snap ? 1 : 0.14;

  // Cab sits just ahead of the glass; lerp lag / pitch can put the camera
  // inside the windshield and fill the view with translucent blue.
  const windshield = train.getObjectByName("windshield");
  if (windshield) windshield.visible = mode !== "cab";

  if (mode === "cab") {
    const anchor = train.getObjectByName("cabAnchor");
    if (anchor) {
      anchor.getWorldPosition(_desired);
      camera.position.lerp(_desired, lerp);
      // Look along pitched train forward (local −Z) so the cab follows grade.
      _ahead
        .set(0, 0.35, -50)
        .applyQuaternion(train.quaternion)
        .add(train.position);
      camera.up.set(0, 1, 0).applyQuaternion(train.quaternion).normalize();
      if (camera.up.y < 0.2) camera.up.set(0, 1, 0);
      camera.lookAt(_ahead);
    }
    return;
  }

  train.getWorldPosition(_target);
  // Aim slightly ahead along the pitched nose so the horizon matches the grade.
  _fwd.set(0, 0, -1).applyQuaternion(train.quaternion).normalize();
  _target.addScaledVector(_fwd, 8);
  _target.y += 1.6;

  const chase = train.getObjectByName("chaseAnchor");
  if (chase) {
    chase.getWorldPosition(_desired);
  } else {
    _desired
      .set(0, 10, 24)
      .applyQuaternion(train.quaternion)
      .add(train.position);
  }

  camera.position.lerp(_desired, lerp);
  camera.up.set(0, 1, 0).applyQuaternion(train.quaternion).normalize();
  if (camera.up.y < 0.2) camera.up.set(0, 1, 0);
  camera.lookAt(_target);
}
