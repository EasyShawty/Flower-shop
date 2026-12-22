/**
 * Throwaway dev viewer for the geometry engine. Plain THREE.Points + OrbitControls.
 * Not the real renderer. Served by `npm run dev` at /dev/geometry.html.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { geometryEngine } from '../src/geometry';
import { validatePointCloud } from '../src/utils/pointcloud';
import { StudioError, type FlowerParams } from '../src/contracts/types';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1); // Z is up in this project

const viewer = document.getElementById('viewer') as HTMLDivElement;
const stats = document.getElementById('stats') as HTMLDivElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#080910');
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
camera.up.set(0, 0, 1);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
viewer.appendChild(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;

const VIEWS: Record<string, [number, number, number]> = {
  side: [4.2, 0, 1.5],
  top: [0.01, -0.01, 6],
  angle: [3, -3.4, 2.8],
};
function setView(name: string): void {
  const v = VIEWS[name];
  camera.position.set(v[0], v[1], v[2]);
  controls.target.set(0, 0, 1.4);
  controls.update();
}
setView('angle');

function resize(): void {
  const w = Math.max(1, viewer.clientWidth);
  const h = Math.max(1, viewer.clientHeight);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let points: THREE.Points | null = null;

const ids = ['openness', 'petalCount', 'petalCurl', 'seed', 'stemBend', 'leafCount', 'pointDensity'] as const;
const el = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;

function readParams(): FlowerParams {
  const p = geometryEngine.defaultFlowerParams('rose');
  for (const id of ids) p[id] = Number(el(id).value);
  p.colorPrimary = el('colorPrimary').value;
  return p;
}

function rebuild(): void {
  for (const id of ids) {
    const out = document.getElementById(`${id}Val`);
    if (out) out.textContent = el(id).value;
  }
  const flower = readParams();
  stats.classList.remove('bad');
  try {
    const t0 = performance.now();
    const cloud = geometryEngine.generate({ type: 'flower', flower });
    const ms = performance.now() - t0;
    const problems = validatePointCloud(cloud);
    const issues = geometryEngine.validate({ type: 'flower', flower });

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(cloud.colors, 3));
    const m = new THREE.PointsMaterial({ size: 0.022, vertexColors: true, sizeAttenuation: true });
    if (points) {
      scene.remove(points);
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
    }
    points = new THREE.Points(g, m);
    scene.add(points);

    stats.textContent =
      `points: ${cloud.count}\ngenerate: ${ms.toFixed(0)} ms\n` +
      `estimate: ${geometryEngine.estimatePointCount({ type: 'flower', flower })}\n` +
      `validatePointCloud: ${problems.length === 0 ? 'OK' : problems.join('; ')}` +
      (issues.length ? `\n` + issues.map((i) => `${i.severity}: ${i.path} ${i.message}`).join('\n') : '');
    if (problems.length) stats.classList.add('bad');
  } catch (e) {
    stats.classList.add('bad');
    stats.textContent = e instanceof StudioError ? `${e.code}: ${e.message}` : String(e);
  }
}

let timer = 0;
for (const id of [...ids, 'colorPrimary']) {
  el(id).addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(rebuild, 50);
  });
}
document.querySelectorAll<HTMLButtonElement>('button[data-view]').forEach((b) =>
  b.addEventListener('click', () => setView(b.dataset.view as string)),
);

rebuild();
(function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
})();
