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

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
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
    const t = (performance.now() - this.t0) / 1000;
    const m = this.reduced ? 0 : 1;
    // a slow, small sway: enough to let the highlights travel, never a spin
    this.mesh.rotation.y = m * Math.sin(t * 0.35) * 0.05; // small, so the word stays level and centred
    this.mesh.rotation.x = 0.1 + m * Math.sin(t * 0.27) * 0.05;
    // rock the studio, never spin it: the warm wall stays in front, the strips slide across
    this.scene.environmentRotation.y = m * Math.sin(t * 0.22) * 0.45;
    this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    if (this.disposed) return;
    if (!document.hidden && !this.reduced) this.render();
    this.raf = requestAnimationFrame(this.loop);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.mesh?.geometry.dispose();
    this.material.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
