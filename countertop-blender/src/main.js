import "./style.css";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const canvas = document.querySelector("#stage");
const blendBtn = document.querySelector("#blend");
const resetBtn = document.querySelector("#reset");

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc9d5dc, 8, 18);

const camera = new THREE.PerspectiveCamera(
  38,
  window.innerWidth / window.innerHeight,
  0.1,
  100,
);
camera.position.set(3.4, 2.35, 4.2);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2.4;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 1.15, 0);
controls.update();

const homeCam = camera.position.clone();
const homeTarget = controls.target.clone();

function makeMatte(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.55,
    metalness: opts.metalness ?? 0.05,
    ...opts,
  });
}

function makeMetal(color, roughness = 0.28) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.85,
  });
}

const steel = makeMetal(0x9aa3ab, 0.32);
const darkSteel = makeMetal(0x5d666e, 0.4);
const teal = makeMatte(0x0f6e63, { roughness: 0.45 });
const rubber = makeMatte(0x2a3036, { roughness: 0.9 });
const glass = new THREE.MeshPhysicalMaterial({
  color: 0xd7e8f2,
  metalness: 0,
  roughness: 0.08,
  transmission: 0.92,
  transparent: true,
  opacity: 1,
  thickness: 0.35,
  ior: 1.45,
  clearcoat: 1,
  clearcoatRoughness: 0.08,
});
const lidPlastic = makeMatte(0xe8eef2, { roughness: 0.35 });
const smoothie = new THREE.MeshStandardMaterial({
  color: 0xe07a3d,
  roughness: 0.55,
  metalness: 0,
  transparent: true,
  opacity: 0.88,
});

const blender = new THREE.Group();
scene.add(blender);

// Counter plane
const counterGeo = new THREE.CircleGeometry(3.6, 64);
const counterMat = makeMatte(0xd9e1e6, { roughness: 0.82 });
const counter = new THREE.Mesh(counterGeo, counterMat);
counter.rotation.x = -Math.PI / 2;
counter.receiveShadow = true;
scene.add(counter);

const ring = new THREE.Mesh(
  new THREE.TorusGeometry(1.05, 0.015, 12, 64),
  makeMatte(0xb7c4cc, { roughness: 0.7 }),
);
ring.rotation.x = Math.PI / 2;
ring.position.y = 0.01;
scene.add(ring);

// Feet
const footGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.06, 24);
for (const [x, z] of [
  [-0.42, -0.28],
  [0.42, -0.28],
  [-0.42, 0.28],
  [0.42, 0.28],
]) {
  const foot = new THREE.Mesh(footGeo, rubber);
  foot.position.set(x, 0.03, z);
  foot.castShadow = true;
  blender.add(foot);
}

// Base body
const base = new THREE.Mesh(
  new RoundedBoxGeometry(1.05, 0.72, 0.78, 6, 0.08),
  steel,
);
base.position.y = 0.42;
base.castShadow = true;
base.receiveShadow = true;
blender.add(base);

const skirt = new THREE.Mesh(
  new THREE.CylinderGeometry(0.52, 0.56, 0.08, 48),
  darkSteel,
);
skirt.position.y = 0.78;
skirt.castShadow = true;
blender.add(skirt);

const accentBand = new THREE.Mesh(
  new THREE.CylinderGeometry(0.505, 0.505, 0.045, 48),
  teal,
);
accentBand.position.y = 0.58;
blender.add(accentBand);

// Dial
const dial = new THREE.Group();
dial.position.set(0, 0.42, 0.41);
blender.add(dial);

const dialFace = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 32), darkSteel);
dialFace.rotation.x = Math.PI / 2;
dialFace.castShadow = true;
dial.add(dialFace);

const dialKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 24), teal);
dialKnob.rotation.x = Math.PI / 2;
dialKnob.position.z = 0.035;
dial.add(dialKnob);

const dialMark = new THREE.Mesh(
  new RoundedBoxGeometry(0.018, 0.04, 0.01, 2, 0.004),
  makeMatte(0xf4fffc),
);
dialMark.position.set(0, 0.025, 0.06);
dial.add(dialMark);

// Collar / blade mount
const collar = new THREE.Mesh(
  new THREE.CylinderGeometry(0.34, 0.38, 0.14, 48),
  darkSteel,
);
collar.position.y = 0.9;
collar.castShadow = true;
blender.add(collar);

const bladeHub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 24), steel);
bladeHub.position.y = 1.0;
blender.add(bladeHub);

const blades = new THREE.Group();
blades.position.y = 1.08;
blender.add(blades);

const bladeMat = makeMetal(0xc5ccd2, 0.2);
for (let i = 0; i < 4; i++) {
  const blade = new THREE.Mesh(
    new RoundedBoxGeometry(0.34, 0.012, 0.06, 2, 0.006),
    bladeMat,
  );
  blade.position.y = 0.01;
  blade.rotation.y = (i * Math.PI) / 2;
  blade.rotation.z = i % 2 === 0 ? 0.18 : -0.18;
  blade.castShadow = true;
  blades.add(blade);
}

// Jar
const jarPoints = [];
for (let i = 0; i <= 24; i++) {
  const t = i / 24;
  const y = t * 1.55;
  const r = 0.36 + Math.sin(t * Math.PI) * 0.05 - t * 0.02;
  jarPoints.push(new THREE.Vector2(r, y));
}
const jarGeo = new THREE.LatheGeometry(jarPoints, 64);
const jar = new THREE.Mesh(jarGeo, glass);
jar.position.y = 1.02;
jar.castShadow = true;
blender.add(jar);

const liquidGeo = new THREE.CylinderGeometry(0.3, 0.32, 0.85, 48);
const liquid = new THREE.Mesh(liquidGeo, smoothie);
liquid.position.y = 1.48;
liquid.scale.set(0.92, 1, 0.92);
blender.add(liquid);

// Handle
const handleCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.34, 1.25, 0),
  new THREE.Vector3(0.58, 1.45, 0),
  new THREE.Vector3(0.6, 1.95, 0),
  new THREE.Vector3(0.38, 2.25, 0),
]);
const handle = new THREE.Mesh(
  new THREE.TubeGeometry(handleCurve, 40, 0.035, 12, false),
  lidPlastic,
);
handle.castShadow = true;
blender.add(handle);

// Lid
const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.1, 48), lidPlastic);
lid.position.y = 2.55;
lid.castShadow = true;
blender.add(lid);

const lidRim = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.03, 48), teal);
lidRim.position.y = 2.5;
blender.add(lidRim);

const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.12, 32), teal);
cap.position.y = 2.66;
cap.castShadow = true;
blender.add(cap);

const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 16), lidPlastic);
capTop.position.y = 2.74;
blender.add(capTop);

// Soft backdrop disc for atmosphere
const backdrop = new THREE.Mesh(
  new THREE.PlaneGeometry(12, 8),
  new THREE.MeshBasicMaterial({
    color: 0xb8c8d0,
    transparent: true,
    opacity: 0.55,
  }),
);
backdrop.position.set(-1.5, 2.2, -3.5);
scene.add(backdrop);

const hemi = new THREE.HemisphereLight(0xf2f6f8, 0x8a969e, 0.85);
scene.add(hemi);

const key = new THREE.DirectionalLight(0xfff4ea, 1.35);
key.position.set(4.5, 6.5, 3.5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 1;
key.shadow.camera.far = 20;
key.shadow.camera.left = -5;
key.shadow.camera.right = 5;
key.shadow.camera.top = 5;
key.shadow.camera.bottom = -5;
key.shadow.bias = -0.0002;
scene.add(key);

const fill = new THREE.DirectionalLight(0xc9e2ef, 0.55);
fill.position.set(-4, 3, -2);
scene.add(fill);

const rimLight = new THREE.DirectionalLight(0xffffff, 0.35);
rimLight.position.set(0, 4, -5);
scene.add(rimLight);

let blending = false;
let bladeSpeed = 0;
let shake = 0;
const clock = new THREE.Clock();
const introStart = performance.now();

blendBtn.addEventListener("click", () => {
  blending = !blending;
  blendBtn.setAttribute("aria-pressed", String(blending));
  blendBtn.textContent = blending ? "Stop" : "Blend";
});

resetBtn.addEventListener("click", () => {
  camera.position.copy(homeCam);
  controls.target.copy(homeTarget);
  controls.update();
});

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
window.addEventListener("resize", onResize);

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  const intro = Math.min(1, (performance.now() - introStart) / 1400);
  const ease = 1 - Math.pow(1 - intro, 3);
  blender.rotation.y = THREE.MathUtils.lerp(-0.55, 0.18, ease);

  const targetSpeed = blending ? 28 : 0;
  bladeSpeed = THREE.MathUtils.damp(bladeSpeed, targetSpeed, 4, dt);
  blades.rotation.y += bladeSpeed * dt;

  shake = THREE.MathUtils.damp(shake, blending ? 1 : 0, 6, dt);
  blender.position.x = Math.sin(t * 42) * 0.004 * shake;
  blender.position.z = Math.cos(t * 37) * 0.003 * shake;
  liquid.rotation.y = t * (0.2 + bladeSpeed * 0.04);
  liquid.position.y = 1.48 + Math.sin(t * 18) * 0.008 * shake;

  dial.rotation.z = THREE.MathUtils.damp(
    dial.rotation.z,
    blending ? -1.1 : 0,
    5,
    dt,
  );

  controls.update();
  renderer.render(scene, camera);
}

animate();
