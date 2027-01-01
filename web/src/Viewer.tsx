import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { besideOf } from './api.ts';

/** For a model made by somebody else: says where a picture beside it is, and nothing else is ever fetched for it. */
export type Beside = (name: string) => string | null;
/** 3D view of a .glb: drag to turn, wheel or two fingers to zoom. It comes from an address, or is there already as data. The figure is the height of a Roblox player, for scale. */
export default function Viewer({ url = '', data, beside }: { url?: string; data?: ArrayBuffer; beside?: Beside }) {
  const box = useRef<HTMLDivElement>(null), wireRef = useRef<(on: boolean) => void>(() => {}), manRef = useRef<(on: boolean) => void>(() => {});
  const [state, setState] = useState<'loading' | 'ok' | string>('loading'), [wire, setWire] = useState(false), [man, setMan] = useState(true), [size, setSize] = useState('');
  const besideRef = useRef(beside); besideRef.current = beside ?? besideOf(url);
  useEffect(() => {
    const el = box.current!; setState('loading'); setWire(false);
    let dead = false, stale = true;
    let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setState('3D cannot be shown here.'); return; }
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true;
    el.appendChild(r.domElement);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1, 0.01, 5000), ctl = new OrbitControls(cam, r.domElement);
    ctl.enableDamping = true;
    const pm = new THREE.PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), 0.04); scene.environment = env.texture; scene.environmentIntensity = 0.7;
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; scene.add(sun, sun.target);
    const draw = () => { if (ctl.update() || stale) { stale = false; r.render(scene, cam); } }; // only when something moved
    const fit = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); stale = true; draw(); });
    fit.observe(el);
    const manager = new THREE.LoadingManager(), near = besideRef.current; if (near) { const base = THREE.LoaderUtils.extractUrlBase(url); manager.setURLModifier((u) => { if (u === url || /^(data|blob):/.test(u)) return u; let name = ''; try { name = u.startsWith(base) ? decodeURIComponent(u.slice(base.length)) : ''; } catch { /* not a name */ } return (/^[\w -][\w .-]*\.(png|jpe?g)$/i.test(name) && near(name)) || 'data:,'; }); }
    const loader = new GLTFLoader(manager), failed = (e: any) => { if (!dead) setState(`The model could not be shown: ${e?.message ?? 'unknown error'}`); }, done = (g: { scene: THREE.Group }) => {
      if (dead) return;
      const m = g.scene; scene.add(m);
      m.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = o.receiveShadow = true; } });
      const b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), R = Math.max(s.length() / 2, 0.05);
      setSize(`${s.x.toFixed(1)} × ${s.y.toFixed(1)} × ${s.z.toFixed(1)}`);
      // The Roblox export is in studs; a player is about 5 studs tall.
      const fig = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0x8a94a3, transparent: true, opacity: 0.55 });
      for (const [w, h, d, x, y] of [[1, 2, 1, -0.5, 1], [1, 2, 1, 0.5, 1], [2, 2, 1, 0, 3], [1, 2, 1, -1.5, 3], [1, 2, 1, 1.5, 3], [1.2, 1.2, 1.2, 0, 4.6]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); p.position.set(x, y, 0); fig.add(p); }
      fig.position.set(b.max.x + 3, b.min.y, c.z); scene.add(fig);
      const grid = new THREE.GridHelper(Math.max(20, Math.ceil(R * 6)), Math.max(20, Math.ceil(R * 6)), 0x7a8494, 0x7a8494); (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.22; grid.position.y = b.min.y - 0.002; scene.add(grid);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 40, R * 40), new THREE.ShadowMaterial({ opacity: 0.25 })); floor.rotation.x = -Math.PI / 2; floor.position.y = b.min.y - 0.004; floor.receiveShadow = true; scene.add(floor);
      sun.position.copy(c).add(new THREE.Vector3(R * 1.6, R * 3, -R * 2)); sun.target.position.copy(c);
      Object.assign(sun.shadow.camera, { left: -R * 2, right: R * 2, top: R * 2, bottom: -R * 2, far: R * 10 }); sun.shadow.camera.updateProjectionMatrix();
      ctl.target.copy(c); cam.near = R / 100; cam.far = R * 100 + 100; cam.position.copy(c).add(new THREE.Vector3(-0.9, 0.55, -1.25).normalize().multiplyScalar(R / Math.sin(Math.atan(Math.tan((19 * Math.PI) / 180) * Math.min(1, cam.aspect))) * (cam.aspect < 1 ? 1 : 1.12))); cam.updateProjectionMatrix();
      wireRef.current = (on) => m.traverse((o) => { const x = o as THREE.Mesh; if (x.isMesh) for (const q of [x.material].flat()) (q as THREE.MeshStandardMaterial).wireframe = on; stale = true; });
      manRef.current = (on) => { fig.visible = on; stale = true; };
      setState('ok'); r.setAnimationLoop(draw);
    };
    if (data) { loader.register((p) => { p.textureLoader = new THREE.TextureLoader(p.options.manager); return { name: 'pictures as elements' }; }); loader.parse(data, '', done, failed); } // the phone page may not fetch what it made itself, only show it
    else loader.load(url, done, undefined, failed);
    return () => {
      dead = true; r.setAnimationLoop(null); fit.disconnect(); ctl.dispose(); env.dispose(); pm.dispose();
      scene.traverse((o) => { const x = o as THREE.Mesh; if (x.isMesh) { x.geometry.dispose(); for (const q of [x.material].flat()) { for (const v of Object.values(q)) if (v instanceof THREE.Texture) v.dispose(); q.dispose(); } } });
      r.dispose(); r.forceContextLoss(); r.domElement.remove();
    };
  }, [url, data]);
  useEffect(() => wireRef.current(wire), [wire, state]); useEffect(() => manRef.current(man), [man, state]);
  return <div className="viewer"><div className="canvas" ref={box} role="img" aria-label="3D view of the model" />
    {state !== 'ok' && <p className="viewer-msg">{state === 'loading' ? 'Loading the model…' : state}</p>}
    {state === 'ok' && <div className="viewer-bar"><span>{size} studs</span><label><input type="checkbox" checked={man} onChange={(e) => setMan(e.target.checked)} /> Player for scale</label><label><input type="checkbox" checked={wire} onChange={(e) => setWire(e.target.checked)} /> Wireframe</label></div>}
  </div>;
}
