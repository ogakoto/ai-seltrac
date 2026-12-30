import * as THREE from "three";

export interface DriveScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  root: THREE.Group;
}

function makeSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#6ec6ff");
  grad.addColorStop(0.45, "#c8e7ff");
  grad.addColorStop(0.72, "#e8f0e4");
  grad.addColorStop(1, "#9aaa88");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function makeGroundTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3d4a32";
  g.fillRect(0, 0, size, size);
  g.strokeStyle = "rgba(255,255,255,0.06)";
  g.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, size);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i);
    g.lineTo(size, i);
    g.stroke();
  }
  // noise speckles
  for (let i = 0; i < 1200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    g.fillStyle = Math.random() > 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.05)";
    g.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(400, 400);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDriveScene(canvas: HTMLCanvasElement): DriveScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = makeSkyTexture();
  scene.fog = new THREE.Fog(0xb8c9b0, 180, 2200);

  const camera = new THREE.PerspectiveCamera(
    55,
    canvas.clientWidth / Math.max(canvas.clientHeight, 1),
    0.4,
    6000,
  );
  camera.position.set(0, 12, 28);

  const hemi = new THREE.HemisphereLight(0xdfecff, 0x4a5538, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2d6, 1.35);
  sun.position.set(120, 180, 60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 500;
  sun.shadow.camera.left = -80;
  sun.shadow.camera.right = 80;
  sun.shadow.camera.top = 80;
  sun.shadow.camera.bottom = -80;
  sun.shadow.bias = -0.0002;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0x9ec9ff, 0.25);
  fill.position.set(-60, 40, -40);
  scene.add(fill);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(30000, 30000),
    new THREE.MeshStandardMaterial({
      map: makeGroundTexture(),
      roughness: 0.95,
      metalness: 0,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.08;
  ground.receiveShadow = true;
  scene.add(ground);

  // Distant horizon ring (simple “hills”)
  const horizon = new THREE.Mesh(
    new THREE.CylinderGeometry(2400, 2400, 40, 48, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x6f7f5c,
      side: THREE.BackSide,
      fog: true,
    }),
  );
  horizon.position.y = 8;
  scene.add(horizon);

  const root = new THREE.Group();
  scene.add(root);

  return { scene, camera, renderer, root };
}

export function resizeDriveScene(drive: DriveScene, canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth;
  const h = Math.max(canvas.clientHeight, 1);
  drive.camera.aspect = w / h;
  drive.camera.updateProjectionMatrix();
  drive.renderer.setSize(w, h, false);
}
