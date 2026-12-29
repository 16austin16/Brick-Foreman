import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { api, useLoad, type World as Data } from './api.ts';

const LABEL = { new: 'New', moved: 'Changed', '': '' };
/** Where the models of one version stand, on the ground the project file makes. Click a name to look at it. */
export default function World({ review }: { review: number }) {
  const w = useLoad<Data>(() => api(`/reviews/${review}/world`), review), box = useRef<HTMLDivElement>(null), look = useRef<(name: string | null) => void>(() => {});
  const [state, setState] = useState<'loading' | 'ok' | string>('loading'), [on, setOn] = useState<string | null>(null), [lost, setLost] = useState<string[]>([]);
  useEffect(() => {
    if (!w.data) return; const el = box.current!, data = w.data; let dead = false; setState('loading'); setOn(null); setLost([]);
    let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setState('This PC cannot show 3D here.'); return; }
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.toneMapping = THREE.ACESFilmicToneMapping; el.appendChild(r.domElement);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, 0.1, 50_000), ctl = new OrbitControls(cam, r.domElement); ctl.enableDamping = true;
    const pm = new THREE.PMREMGenerator(r), env = pm.fromScene(new RoomEnvironment(), 0.04); scene.environment = env.texture; scene.environmentIntensity = 0.7;
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(0.5, 1, -0.7); scene.add(sun);
    const fit = new ResizeObserver(() => { const x = el.clientWidth, y = el.clientHeight; if (!x || !y) return; r.setSize(x, y); cam.aspect = x / y; cam.updateProjectionMatrix(); }); fit.observe(el);
    const frame = (cf: number[], scale = 1) => new THREE.Matrix4().set(cf[3], cf[4], cf[5], cf[0], cf[6], cf[7], cf[8], cf[1], cf[9], cf[10], cf[11], cf[2], 0, 0, 0, 1).multiply(new THREE.Matrix4().makeScale(scale, scale, scale));
    const add = (o: THREE.Object3D, m: THREE.Matrix4) => { m.decompose(o.position, o.quaternion, o.scale); scene.add(o); return o; };
    const cube = new THREE.BoxGeometry(1, 1, 1);
    for (const p of data.parts) { const m = new THREE.Mesh(cube, new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(p.color[0], p.color[1], p.color[2], THREE.SRGBColorSpace), roughness: 0.9, transparent: p.see > 0, opacity: 1 - p.see })); add(m, frame(p.cf).multiply(new THREE.Matrix4().makeScale(p.size[0], p.size[1], p.size[2]))); }
    const things = new Map<string, THREE.Object3D>(), all = new THREE.Box3(), mark = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(0x4c8dff)); mark.visible = false; scene.add(mark);
    const see = (b: THREE.Box3) => { const c = b.getCenter(new THREE.Vector3()), R = Math.max(b.getSize(new THREE.Vector3()).length() / 2, 3); ctl.target.copy(c); cam.position.copy(c).add(new THREE.Vector3(-0.7, 0.75, -1.1).normalize().multiplyScalar(R / Math.sin(Math.PI / 8) * 1.1)); };
    const loader = new GLTFLoader(), files = [...new Set(data.placed.flatMap((p) => p.path ?? []))];
    Promise.all(files.map((f) => loader.loadAsync(`/api/reviews/${review}/blob?path=${encodeURIComponent(f)}`).then((g) => [f, g.scene] as const, () => [f, null] as const))).then((l) => {
      const models = new Map(l); if (dead) return;
      for (const p of data.placed) {
        const m = p.path ? models.get(p.path) : null; // a big model of an imported game is not in the version, so a block stands for it
        const o = m ? m.clone() : new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4).translate(0, 2, 0), new THREE.MeshStandardMaterial({ color: 0x8a94a3 })), holder = new THREE.Group(); holder.add(o);
        add(holder, frame(p.cf, p.scale)); holder.updateMatrixWorld(true); things.set(p.name, holder); all.expandByObject(holder);
      }
      setLost(data.placed.filter((p) => !(p.path && models.get(p.path))).map((p) => p.name));
      if (all.isEmpty()) all.set(new THREE.Vector3(-20, 0, -20), new THREE.Vector3(20, 10, 20)); see(all);
      look.current = (name) => { const o = name ? things.get(name) : null; mark.visible = !!o; if (o) mark.box.setFromObject(o); see(o ? mark.box : all); };
      setState('ok'); r.setAnimationLoop(() => { ctl.update(); r.render(scene, cam); });
    }).catch((e) => { if (!dead) setState(`This could not be shown: ${e.message}`); });
    return () => {
      dead = true; look.current = () => {}; r.setAnimationLoop(null); fit.disconnect(); ctl.dispose(); env.dispose(); pm.dispose();
      scene.traverse((o) => { const x = o as THREE.Mesh; if (x.geometry) { x.geometry.dispose(); for (const q of [x.material].flat()) { for (const v of Object.values(q)) if (v instanceof THREE.Texture) v.dispose(); q.dispose(); } } });
      r.dispose(); r.forceContextLoss(); r.domElement.remove();
    };
  }, [w.data]);
  const pick = (name: string | null) => { setOn(name); look.current(name); };
  if (w.error) return <p className="empty">{w.error}</p>;
  const rank = { new: 0, moved: 1, '': 2 };
  return <div className="world">
    <div className="viewer"><div className="canvas" ref={box} role="img" aria-label="3D view of where the models stand" />{state !== 'ok' && <p className="viewer-msg">{state === 'loading' ? 'Loading the world…' : state}</p>}</div>
    {w.data && <aside><div className="world-head"><strong>{w.data.placed.length} placed</strong>{on && <button onClick={() => pick(null)}>Show all</button>}</div>
      <ul>{w.data.placed.toSorted((a, b) => rank[a.change] - rank[b.change]).map((p) => <li key={p.name}><button aria-pressed={on === p.name} onClick={() => pick(p.name)}><span>{p.name}</span><small>{p.model}{p.change && <b>{LABEL[p.change]}</b>}</small></button></li>)}</ul>
      {w.data.gone.length > 0 && <p className="muted small">Taken out: {w.data.gone.join(', ')}</p>}
      {lost.length > 0 && <p className="muted small">Shown as a grey block, because the model is too big to be part of the version: {lost.slice(0, 12).join(', ')}{lost.length > 12 && ` and ${lost.length - 12} more`}</p>}
      <p className="muted small">The ground shows what the game's files put in the world. Things you only have in Studio, or that code makes, are not here.</p></aside>}
  </div>;
}
