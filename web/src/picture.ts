// Draws the picture on a model's card, for models that came without one (from an imported game). Done once; the app keeps the result.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const W = 960, H = 600, RAD = Math.PI / 180;
interface Studio { r: THREE.WebGLRenderer; scene: THREE.Scene; sun: THREE.DirectionalLight; floor: THREE.Mesh; close(): void }
let studio: Studio | null = null, idle = 0;
function open(): Studio {
  if (studio) return studio;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }), scene = new THREE.Scene(); r.setSize(W, H, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true;
  const pm = new THREE.PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), 0.04); scene.environment = env.texture; scene.environmentIntensity = 0.8; scene.background = new THREE.Color(0x4a515c);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  return studio = { r, scene, sun, floor, close() { env.dispose(); pm.dispose(); floor.geometry.dispose(); (floor.material as THREE.Material).dispose(); r.dispose(); r.forceContextLoss(); studio = null; } };
}
function clear(o: THREE.Object3D) { o.traverse((o) => { const x = o as THREE.Mesh; if (!x.isMesh) return; x.geometry.dispose(); for (const q of [x.material].flat()) { for (const v of Object.values(q)) if (v instanceof THREE.Texture) { (v.image as ImageBitmap | undefined)?.close?.(); v.dispose(); } q.dispose(); } }); }

/** The pieces of a kit often lie far apart, so in a picture of all of it they would be specks. Then they are moved together, in rows. */
function gather(m: THREE.Object3D) {
  let top = m; while (top.children.length === 1 && !(top as THREE.Mesh).isMesh) top = top.children[0];
  m.updateMatrixWorld(true); const V = () => new THREE.Vector3(), whole = new THREE.Box3().setFromObject(m).getSize(V()), long = Math.max(whole.x, whole.z);
  // What touches belongs together, such as a parasol and its pole.
  let sets: { of: THREE.Object3D[]; b: THREE.Box3 }[] = []; if (top.children.length > 2000) return;
  for (const o of top.children) {
    const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) continue; let mine = { of: [o], b };
    for (;;) { const near = mine.b.clone().expandByScalar(long * 0.002), hit = sets.filter((x) => x.b.intersectsBox(near)); if (!hit.length) break; for (const h of hit) mine = { of: [...mine.of, ...h.of], b: mine.b.clone().union(h.b) }; sets = sets.filter((x) => !hit.includes(x)); }
    sets.push(mine);
  }
  const all = sets.map((x) => ({ ...x, s: x.b.getSize(V()), c: x.b.getCenter(V()) })), used = all.reduce((n, p) => n + p.s.x * p.s.z, 0);
  if (all.length < 3 || used * 6 > long * long || all.some((p) => Math.max(p.s.x, p.s.z) > long * 0.35)) return;
  // The camera looks from the front, which is -Z, so tall ones go to the back.
  const gap = Math.sqrt(used / all.length) * 0.15, wide = Math.max(Math.sqrt(used) * 1.4, ...all.map((p) => p.s.x)); let x = 0, z = 0, deep = 0;
  for (const p of all.sort((a, b) => a.s.y - b.s.y)) {
    if (x > 0 && x + p.s.x > wide) { x = 0; z += deep + gap; deep = 0; }
    const by = new THREE.Vector3(x + p.s.x / 2 - p.c.x, -p.b.min.y, z + p.s.z / 2 - p.c.z);
    for (const o of p.of) o.position.copy(top.worldToLocal(o.getWorldPosition(V()).add(by)));
    x += p.s.x + gap; deep = Math.max(deep, p.s.z);
  }
  m.updateMatrixWorld(true);
}

async function draw(url: string): Promise<Blob> {
  const m = (await new GLTFLoader().loadAsync(url)).scene, { r, scene, sun, floor } = open(); scene.add(m);
  try {
    gather(m); m.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
    const b = new THREE.Box3().setFromObject(m); if (b.isEmpty()) throw new Error('Nothing to see in it');
    const c = b.getCenter(new THREE.Vector3()), R = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 0.05), cam = new THREE.PerspectiveCamera(30, W / H, R / 100, R * 100), from = new THREE.Vector3(-0.9, 0.55, -1.25).normalize();
    // As close as it goes with every corner of the model in the picture.
    const z = from, x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x), ty = Math.tan(15 * RAD) * 0.88, tx = ty * W / H; let far = 0;
    for (let i = 0; i < 8; i++) { const p = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(c); far = Math.max(far, p.dot(z) + Math.max(Math.abs(p.dot(x)) / tx, Math.abs(p.dot(y)) / ty)); }
    cam.position.copy(c).addScaledVector(from, far); cam.lookAt(c);
    floor.scale.setScalar(R * 40); floor.position.set(c.x, b.min.y - R * 0.002, c.z);
    sun.position.copy(c).add(new THREE.Vector3(-R * 1.2, R * 3, -R * 2)); sun.target.position.copy(c); Object.assign(sun.shadow.camera, { left: -R * 2, right: R * 2, top: R * 2, bottom: -R * 2, near: R * 0.1, far: R * 10 }); sun.shadow.camera.updateProjectionMatrix();
    r.render(scene, cam);
    return await new Promise<Blob>((ok, no) => r.domElement.toBlob((p) => p ? ok(p) : no(new Error('No picture came out')), 'image/jpeg', 0.88));
  } finally { scene.remove(m); clear(m); }
}

/** What was drawn while this window is open, by the model's own key. */
const done = new Map<string, Promise<string>>(); let turn: Promise<unknown> = Promise.resolve();
/** The picture of a model, one after another. `wanted` is asked when its turn comes, so cards that were scrolled past do not hold up the others. */
export function pictureOf(key: string, url: string, wanted: () => boolean): Promise<string | null> {
  const had = done.get(key); if (had) return had;
  const mine = turn.then(async () => {
    if (done.has(key)) return done.get(key)!; if (!wanted()) return null; clearTimeout(idle);
    const p = draw(url).then(async (b) => { const r = await fetch(`/api/models/drawn/${key}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: b }); return r.ok ? await r.json() as string : URL.createObjectURL(b); });
    done.set(key, p); try { return await p; } finally { idle = window.setTimeout(() => studio?.close(), 5000); }
  });
  turn = mine.catch(() => {}); return mine;
}
