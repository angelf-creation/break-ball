import * as THREE from 'three';
import { TTFLoader } from 'three/examples/jsm/loaders/TTFLoader.js';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A word set in EasyBond, puffed up into liquid gold: the real glyph outlines,
 * extruded with a deep round bevel and shaded smooth, so the letters read as
 * poured metal. Reflections come from a dark studio with a few light strips
 * (chrome looks like chrome only when it has something dark to reflect); the
 * studio rocks slowly so the highlights glide over the letters.
 *
 * Own small canvas and renderer, independent of the orb scene.
 */
export interface GoldTitleOptions {
  text: string;
  fontUrl: string;
  reducedMotion: boolean;
  /** width / height of the framed word, known once the font is parsed */
  onReady?: (aspect: number) => void;
  onError?: (e: unknown) => void;
}

function studio(): THREE.Scene {
  const env = new THREE.Scene();
  // near-black warm room: the dark half of every reflection
  env.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0b0805, side: THREE.BackSide })));
  const strip = (w: number, h: number, c: number, i: number, pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  strip(14, 3.2, 0xfff4e0, 3.2, [0, 9, 4]); // overhead softbox: the bright crown on every letter
  strip(1.6, 12, 0xffffff, 4.5, [-9, 1, 5]); // tall left strip: a crisp vertical glint
  strip(1.2, 10, 0xffe7c2, 3.0, [9, -1, 3]); // right strip, warmer
  strip(10, 1.4, 0xffb45a, 1.6, [0, -8, 6]); // low amber bounce under the curves
  strip(3, 3, 0xffffff, 6.0, [3, 4, 10]); // small key in front: the sparkle
  // broad warm wall behind the camera: what the letter faces see head-on, so they glow gold, not black
  strip(18, 8, 0xffd9a0, 1.1, [0, 1.5, 12]);
  strip(6, 2.5, 0xfff0d8, 1.8, [-4, 3.5, 11]); // brighter patch on it: a gradient across the faces
  return env;
}

export class GoldTitle {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(16, 1, 0.1, 100);
  private mesh: THREE.Mesh | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private material: THREE.MeshPhysicalMaterial;
  private ro: ResizeObserver;
  private raf = 0;
  private t0 = performance.now();
  private size = new THREE.Vector3(1, 1, 1);
  private disposed = false;
  private reduced: boolean;
  // ---- touch / pointer response: a warm light follows the finger, the word leans toward it ----
  /** a small warm lamp in front of the letters, moved by the pointer */
  private lamp = new THREE.PointLight(0xffc27a, 0, 0, 1.6);
  private pTarget = new THREE.Vector2(); // pointer over the word, -1..1
  private glowTarget = 0; // 0 idle, 0.6 hovered, 1 pressed
  private glow = 0;
  private lit = new THREE.Vector2(); // where the lamp is, damped
  // spring for the lean (critically damped-ish, so it settles without a bounce you notice)
  private lean = new THREE.Vector2();
  private leanV = new THREE.Vector2();
  private last = performance.now();
  private pressTimer = 0;

  constructor(private host: HTMLElement, private opts: GoldTitleOptions) {
    this.reduced = opts.reducedMotion;
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const c = this.renderer.domElement;
    c.style.width = '100%';
    c.style.height = '100%';
    c.style.display = 'block';
    host.appendChild(c);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = studio();
    this.envRT = pmrem.fromScene(env, 0.02);
    env.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    pmrem.dispose();
    this.scene.environment = this.envRT.texture;

    this.material = new THREE.MeshPhysicalMaterial({
      color: 0xf0c470, // warm 18k gold
      metalness: 1,
      roughness: 0.15,
      clearcoat: 0.5,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.15,
    });

    this.lamp.position.set(0, 0, 1.2);
    this.scene.add(this.lamp);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    // the sign takes touches itself (the overlay around it does not)
    host.style.pointerEvents = 'auto';
    host.style.touchAction = 'manipulation';
    host.addEventListener('pointermove', this.onMove);
    host.addEventListener('pointerenter', this.onMove);
    host.addEventListener('pointerdown', this.onDown);
    host.addEventListener('pointerup', this.onUp);
    host.addEventListener('pointercancel', this.onLeave);
    host.addEventListener('pointerleave', this.onLeave);
    this.load();
  }

  private async load() {
    try {
      const buf = await (await fetch(this.opts.fontUrl)).arrayBuffer();
      // ~0.1 s of geometry work: wait until the orb has started and the browser is idle
      await new Promise<void>((res) =>
        'requestIdleCallback' in window ? window.requestIdleCallback(() => res(), { timeout: 800 }) : setTimeout(res, 300),
      );
      if (this.disposed) return;
      // OTF (CFF) outlines wind the other way from TrueType: without this the counters fill in
      const loader = new TTFLoader();
      loader.reversed = true;
      const font = new Font(loader.parse(buf) as never);
      let g: THREE.BufferGeometry = new TextGeometry(this.opts.text, {
        font,
        size: 1,
        depth: 0.08,
        curveSegments: 8,
        bevelEnabled: true,
        // the bevel runs inward (negative offset), so each stroke rounds off from its edge
        // towards its spine like a poured tube, and the letters keep their width and counters
        bevelThickness: 0.14,
        bevelSize: 0.055,
        bevelOffset: -0.055,
        bevelSegments: 6,
      });
      // one smooth skin: weld the cap, bevel and side so the light flows round each letter
      g.deleteAttribute('normal');
      g.deleteAttribute('uv');
      g = mergeVertices(g, 1e-4);
      g.computeVertexNormals();
      g.center();
      g.computeBoundingBox();
      g.boundingBox!.getSize(this.size);
      this.mesh = new THREE.Mesh(g, this.material);
      this.scene.add(this.mesh);
      this.opts.onReady?.(this.size.x / this.size.y);
      this.resize();
      this.loop();
    } catch (e) {
      this.opts.onError?.(e);
    }
  }

  private setPointer(e: PointerEvent) {
    const r = this.host.getBoundingClientRect();
    this.pTarget.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    this.pTarget.clampScalar(-1, 1);
  }
  private onMove = (e: PointerEvent) => {
    this.setPointer(e);
    // a mouse hovering warms it a little; a finger only lights it while it touches
    if (e.pointerType === 'mouse' && this.glowTarget < 0.6) this.glowTarget = 0.6;
  };
  private onDown = (e: PointerEvent) => {
    this.setPointer(e);
    this.glowTarget = 1;
    clearTimeout(this.pressTimer);
  };
  private onUp = (e: PointerEvent) => {
    // a tap glows, then eases back; never a stuck hover on touch screens
    clearTimeout(this.pressTimer);
    this.pressTimer = window.setTimeout(() => {
      this.glowTarget = e.pointerType === 'mouse' ? 0.6 : 0;
    }, 260);
  };
  private onLeave = () => {
    clearTimeout(this.pressTimer);
    this.glowTarget = 0;
    this.pTarget.set(0, 0);
  };

  setReducedMotion(v: boolean) {
    this.reduced = v;
    this.render();
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // frame the word with a little air for the sway and the bevel's glints
    const pad = 1.16;
    const halfH = (this.size.y / 2) * pad;
    const halfW = (this.size.x / 2) * pad;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max(halfH / tan, halfW / (tan * this.camera.aspect)) + this.size.z;
    this.camera.position.set(0, 0, dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private render() {
    if (!this.mesh || this.disposed) return;
    const now = performance.now();
    const t = (now - this.t0) / 1000;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const m = this.reduced ? 0 : 1;
    // light: eased in and out (frame-rate independent), slower to fade than to rise, like a warm bulb
    const kGlow = 1 - Math.exp(-dt * (this.glowTarget > this.glow ? 6 : 2.2));
    this.glow += (this.glowTarget - this.glow) * kGlow;
    this.lit.lerp(this.pTarget, 1 - Math.exp(-dt * 7));
    const hw = this.size.x / 2, hh = this.size.y / 2;
    this.lamp.position.set(this.lit.x * hw * 0.9, this.lit.y * hh * 1.4, 0.9);
    this.lamp.intensity = this.glow * 2.6;
    this.material.envMapIntensity = 1.15 + this.glow * 0.35;
    // the lean: a soft spring toward the pointer (a few degrees), then home when it leaves
    const goal = this.glowTarget > 0 ? this.pTarget : this.pTarget.set(0, 0);
    const k = 40, c = 2 * Math.sqrt(k) * 0.9;
    this.leanV.x += (k * (goal.x - this.lean.x) - c * this.leanV.x) * dt;
    this.leanV.y += (k * (goal.y - this.lean.y) - c * this.leanV.y) * dt;
    this.lean.addScaledVector(this.leanV, dt);
    // a slow, small sway: enough to let the highlights travel, never a spin
    this.mesh.rotation.y = m * (Math.sin(t * 0.35) * 0.05 + this.lean.x * 0.09); // small, so the word stays level and centred
    this.mesh.rotation.x = 0.1 + m * (Math.sin(t * 0.27) * 0.05 - this.lean.y * 0.1);
    // rock the studio, never spin it: the warm wall stays in front, the strips slide across
    this.scene.environmentRotation.y = m * Math.sin(t * 0.22) * 0.45;
    this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    if (this.disposed) return;
    // reduced motion: still, but the light still answers a touch
    // hidden (another material is showing): no drawing at all until it is back
    const shown = this.host.offsetParent !== null;
    if (shown && !document.hidden && (!this.reduced || this.glow > 0.002 || this.glowTarget > 0)) this.render();
    this.raf = requestAnimationFrame(this.loop);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.pressTimer);
    this.host.removeEventListener('pointermove', this.onMove);
    this.host.removeEventListener('pointerenter', this.onMove);
    this.host.removeEventListener('pointerdown', this.onDown);
    this.host.removeEventListener('pointerup', this.onUp);
    this.host.removeEventListener('pointercancel', this.onLeave);
    this.host.removeEventListener('pointerleave', this.onLeave);
    this.ro.disconnect();
    this.mesh?.geometry.dispose();
    this.material.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
