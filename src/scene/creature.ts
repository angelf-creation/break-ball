import * as THREE from 'three';

/** A modelled scene inside the ball: its group, its crossfade weight, and what it owns. */
type Uniforms = Record<string, { value: unknown }>;

export class Creature {
  readonly group = new THREE.Group();
  private w = { value: 0 };
  private mats: THREE.ShaderMaterial[] = [];
  private geos: THREE.BufferGeometry[] = [];
  constructor(private shared: Uniforms) {}

  add(geo: THREE.BufferGeometry, vert: string, frag: string, order: number, extra: Uniforms = {}, opts: Partial<THREE.ShaderMaterialParameters> = {}) {
    const m = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag,
      uniforms: { ...this.shared, uW: this.w, ...extra },
      transparent: true, side: THREE.DoubleSide, ...opts,
    });
    const mesh = new THREE.Mesh(geo, m);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    this.mats.push(m);
    if (!this.geos.includes(geo)) this.geos.push(geo);
    this.group.add(mesh);
    return mesh;
  }
  /** set once the picture is in; until then the scene stays faded out */
  photoLoaded = false;
  private ready: { value: number } | null = null;
  waitForPhoto() {
    return (this.ready = { value: 0 });
  }
  private owned: { dispose(): void }[] = [];
  own(d: { dispose(): void }) {
    this.owned.push(d);
  }
  addPoints(geo: THREE.BufferGeometry, vert: string, frag: string, order: number, extra: Uniforms = {}, opts: Partial<THREE.ShaderMaterialParameters> = {}) {
    const m = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, uniforms: { ...this.shared, uW: this.w, ...extra },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...opts,
    });
    const pts = new THREE.Points(geo, m);
    pts.renderOrder = order;
    pts.frustumCulled = false;
    this.mats.push(m);
    this.geos.push(geo);
    this.group.add(pts);
    return pts;
  }
  setWeight(w: number, dt = 0.016) {
    if (this.ready && this.photoLoaded) this.ready.value += (1 - this.ready.value) * (1 - Math.exp(-dt * 2.5));
    this.w.value = w;
    this.group.visible = w > 0.002;
  }
  dispose() {
    this.mats.forEach((m) => m.dispose());
    this.geos.forEach((g) => g.dispose());
    this.owned.forEach((o) => o.dispose());
  }
}
