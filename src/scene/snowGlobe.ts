import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Creature } from './creature';

/**
 * Winter Globe: a real snow globe. Physically based glass (transmission, index of refraction,
 * thickness) over a miniature winter scene modelled in three.js, after the reference video: a
 * snowy ski slope with carved tracks and tiny skiers, snow-laden firs, a white deer, distant
 * snowy mountains under a deep blue sky, and in the middle (where the video had a packet) a
 * lit Christmas tree with ornaments, fairy lights, a gold star and presents. Snow falls inside,
 * settles on the ground, and swirls up again when the globe is shaken (dragged or tapped).
 *
 * Units: 1 = the ball's radius; the group sits inside the orb's group, so it turns with it.
 * Lit by its own lights and an environment map made in code (a soft winter-evening room, run
 * through PMREMGenerator), so nothing is downloaded. Lights only affect these standard materials;
 * the rest of the app draws with its own shaders.
 */

const R_IN = 0.93; // the inside of the glass

/** the ground: a slope rising toward the back right, with a ski track carved down it */
function trackX(z: number) {
  return 0.22 * Math.sin(z * 2.3 + 0.7) - 0.05;
}
function groundY(x: number, z: number) {
  const slope = 0.34 * smooth(0.45, -0.75, z) * (0.55 + 0.45 * smooth(-0.7, 0.6, x));
  const bumps = 0.022 * Math.sin(x * 7.1 + z * 3.3) * Math.cos(z * 5.7 - x * 2.1) + 0.012 * Math.sin(x * 15 + z * 11);
  const tx = trackX(z);
  const groove = 0.007 * (Math.exp(-(((x - tx - 0.02) / 0.007) ** 2)) + Math.exp(-(((x - tx + 0.02) / 0.007) ** 2)));
  return -0.5 + slope + bumps - groove * smooth(-0.85, -0.55, z) * smooth(0.75, 0.55, z);
}
function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** a fir: drooping tiers of branches; snow lies on the upward faces (vertex colours) */
function firGeometry(h: number, r: number, tiers: number, snow: number, seed: number, dark: THREE.Color, light: THREE.Color) {
  const parts: THREE.BufferGeometry[] = [];
  const white = new THREE.Color('#f3f6fb');
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1);
    const rad = r * (1 - 0.78 * k) * (0.9 + 0.2 * hash(seed + i));
    const th = (h * 0.42) * (1 - 0.35 * k);
    const y0 = h * 0.12 + k * h * 0.7;
    const g = new THREE.ConeGeometry(rad, th, 28, 3, true);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
      const a = Math.atan2(z, x);
      // ragged, drooping branch tips along the lower edge
      const edge = Math.max(0, -y / th + 0.5);
      const tip = 1 + 0.16 * Math.sin(a * 9 + seed + i) * edge + 0.06 * Math.sin(a * 23 + i) * edge;
      pos.setXYZ(v, x * tip, y - 0.25 * th * edge * (0.5 + 0.5 * Math.sin(a * 9 + seed)) * 0.4, z * tip);
    }
    g.translate(0, y0 + th / 2, 0);
    g.computeVertexNormals();
    const col = new Float32Array(pos.count * 3);
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    for (let v = 0; v < pos.count; v++) {
      const ny = nrm.getY(v);
      const n = hash(v * 0.37 + seed * 3 + i);
      const c = dark.clone().lerp(light, 0.25 + 0.5 * n * (pos.getY(v) / h));
      // snow on the upper faces of each tier
      const s = snow * smooth(0.15, 0.55, ny + 0.25 * (n - 0.5));
      c.lerp(white, s);
      col.set([c.r, c.g, c.b], v * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  // trunk
  const trunk = new THREE.CylinderGeometry(r * 0.08, r * 0.11, h * 0.2, 10);
  trunk.translate(0, h * 0.1, 0);
  const tc = new Float32Array((trunk.attributes.position as THREE.BufferAttribute).count * 3);
  const bark = new THREE.Color('#4a3226');
  for (let v = 0; v < tc.length / 3; v++) tc.set([bark.r, bark.g, bark.b], v * 3);
  trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  parts.push(trunk);
  const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  parts.forEach((p) => p.dispose());
  return geo;
}

/** a five-pointed star, slightly bevelled */
function starGeometry(rOut: number, rIn: number, depth: number) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? rIn : rOut;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: depth * 0.4, bevelThickness: depth * 0.5, bevelSegments: 2 });
  g.center();
  return g;
}

const SNOW_VERT = /* glsl */ `
attribute float aSize;
attribute float aGlint;
uniform float uPx;
uniform float uTime;
varying float vGlint;
varying float vAlpha;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPx / max(-mv.z, 0.1);
  vGlint = pow(max(sin(uTime * (0.8 + aGlint * 2.0) + aGlint * 60.0), 0.0), 30.0);
  vAlpha = 1.0;
}`;
const SNOW_FRAG = /* glsl */ `
uniform float uW;
varying float vGlint;
varying float vAlpha;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.15, d);
  gl_FragColor = vec4(vec3(0.9, 0.93, 0.98) * (0.75 + 0.6 * vGlint), a * 0.9 * uW * vAlpha);
}`;

/** the sky painted on the inside back of the globe: deep winter blue, snowy mountains, haze */
const DOME_VERT = /* glsl */ `
varying vec3 vP;
void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DOME_FRAG = /* glsl */ `
uniform float uW;
uniform float uTime;
varying vec3 vP;
float h1(float x){ return fract(sin(x * 91.345) * 47453.5453); }
float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
void main(){
  vec3 d = normalize(vP);
  float y = d.y;
  // a deep, slightly violet winter blue overhead, paler and hazier toward the horizon
  vec3 sky = mix(vec3(0.16, 0.25, 0.42), vec3(0.015, 0.04, 0.13), smoothstep(-0.05, 0.75, y));
  // faint stars high up (cells in 3D, so nothing stretches near the top)
  vec3 sc = d * 70.0, si = floor(sc), sf = fract(sc) - 0.5;
  float st = step(0.97, h1(si.x * 7.1 + si.y * 13.7 + si.z * 3.3)) * exp(-dot(sf, sf) * 30.0) * smoothstep(0.35, 0.8, y);
  sky += vec3(0.8, 0.85, 1.0) * st * 0.6;
  // distant snowy mountains along the back
  float az = atan(d.x, -d.z);
  float ridge = 0.02 + 0.16 * n1(az * 2.4 + 3.0) + 0.07 * n1(az * 6.0) + 0.02 * n1(az * 17.0);
  float m = smoothstep(ridge + 0.004, ridge - 0.004, y);
  float snowline = smoothstep(ridge - 0.12, ridge - 0.02, y) * (0.6 + 0.4 * n1(az * 30.0 + y * 40.0));
  vec3 mount = mix(vec3(0.1, 0.15, 0.24), vec3(0.5, 0.58, 0.7), snowline);
  mount = mix(mount, sky, 0.35);                                        // the haze of distance
  vec3 c = mix(sky, mount, m);
  c = mix(c, vec3(0.32, 0.38, 0.5), smoothstep(0.1, -0.2, y) * 0.5);     // low haze
  gl_FragColor = vec4(c, uW);
}`;

export class SnowGlobe extends Creature {
  private std: THREE.Material[] = [];
  private env: THREE.Texture;
  private snowGeo: THREE.BufferGeometry;
  private snowMat: THREE.ShaderMaterial;
  private domeMat: THREE.ShaderMaterial;
  private N: number;
  private p: Float32Array;
  private v: Float32Array;
  private rest: Uint8Array;
  private lights: THREE.InstancedMesh;
  private lightBase: THREE.Color[] = [];
  private skiers: THREE.Group[] = [];
  private time = 0;
  private shakeE = 0;

  constructor(U: Record<string, { value: unknown }>, renderer: THREE.WebGLRenderer, compact: boolean) {
    super(U);
    const g = this.group;
    // reflections: a soft winter-evening surround made in code (deep blue above, a pale snowy
    // horizon, one large soft window of light and a warm glow from a fire across the room),
    // blurred into an environment map, so the glass shows gentle curved highlights, not boxes
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new THREE.Scene();
    const roomMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP;
        void main(){
          vec3 d = normalize(vP);
          vec3 c = mix(vec3(0.16, 0.2, 0.3), vec3(0.02, 0.03, 0.07), smoothstep(-0.1, 0.8, d.y));
          c = mix(c, vec3(0.05, 0.05, 0.06), smoothstep(-0.05, -0.5, d.y));
          c += vec3(1.0, 0.98, 0.95) * 2.2 * smoothstep(0.86, 0.95, dot(d, normalize(vec3(-0.6, 0.65, 0.45))));
          c += vec3(1.0, 0.55, 0.25) * 0.5 * smoothstep(0.6, 0.95, dot(d, normalize(vec3(0.8, -0.1, -0.5))));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const roomBall = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), roomMat);
    room.add(roomBall);
    this.env = pm.fromScene(room, 0.03).texture;
    roomBall.geometry.dispose();
    roomMat.dispose();
    pm.dispose();

    const std = <T extends THREE.Material>(m: T) => {
      this.std.push(m);
      return m;
    };

    // ---- lights (they reach only the globe's standard materials)
    g.add(new THREE.HemisphereLight(new THREE.Color('#9fb6e0'), new THREE.Color('#d9dde6'), 0.55));
    const key = new THREE.DirectionalLight(new THREE.Color('#e6eeff'), 0.85);
    key.position.set(-0.6, 1.2, 0.8);
    g.add(key);
    const warm = new THREE.PointLight(new THREE.Color('#ffb36b'), 0.5, 1.0, 1.6);
    warm.position.set(-0.06, -0.12, 0.2);
    g.add(warm);

    // ---- the sky behind, on the inside back of the globe
    this.domeMat = new THREE.ShaderMaterial({ vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, transparent: true, uniforms: { uW: { value: 0 }, uTime: { value: 0 } } });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R_IN, 64, 32), this.domeMat);
    dome.renderOrder = 1;
    g.add(dome);

    // ---- the snowy ground: a slope with a ski track, filling the bottom of the globe
    const snowMat = std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#dfe6f0'), roughness: 0.85, metalness: 0, envMap: this.env, envMapIntensity: 0.4 }));
    const ground = new THREE.PlaneGeometry(2 * R_IN, 2 * R_IN, compact ? 110 : 170, compact ? 110 : 170);
    ground.rotateX(-Math.PI / 2);
    const gp = ground.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gp.count; i++) {
      let x = gp.getX(i), z = gp.getZ(i);
      const y = groundY(x, z);
      const rMax = Math.sqrt(Math.max(R_IN * R_IN - y * y, 0)) * 0.995;
      const rr = Math.hypot(x, z);
      if (rr > rMax) {
        x *= rMax / rr;
        z *= rMax / rr;
      }
      gp.setXYZ(i, x, groundY(x, z), z);
    }
    ground.computeVertexNormals();
    g.add(new THREE.Mesh(ground, snowMat));
    // the snow below the surface, so the bottom of the globe is full
    const below = new THREE.SphereGeometry(R_IN * 0.995, 64, 24, 0, Math.PI * 2, Math.PI * 0.64, Math.PI * 0.36);
    g.add(new THREE.Mesh(below, snowMat));

    // ---- snowy firs around the edge (sized so they stay inside the glass)
    const firMat = std(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, envMap: this.env, envMapIntensity: 0.25 }));
    const dark = new THREE.Color('#14301f'), light = new THREE.Color('#2e5a3a');
    const firs: [number, number, number, number][] = [
      [-0.55, -0.35, 0.42, 0.15], [-0.32, -0.6, 0.5, 0.17], [0.05, -0.7, 0.36, 0.13], [0.35, -0.55, 0.46, 0.15],
      [0.62, -0.18, 0.4, 0.14], [-0.72, 0.05, 0.3, 0.11], [0.6, 0.3, 0.26, 0.1], [-0.55, 0.45, 0.22, 0.09],
    ];
    firs.forEach(([x, z, h, r], i) => {
      const y = groundY(x, z) - 0.01;
      const top = Math.sqrt(Math.max(R_IN * R_IN - x * x - z * z, 0)) - 0.04;
      const hh = Math.min(h, top - y);
      if (hh < 0.08) return;
      const geo = firGeometry(hh, r * (hh / h), 6, 0.85, i * 7.3, dark, light);
      const m = new THREE.Mesh(geo, firMat);
      m.position.set(x, y, z);
      m.rotation.y = hash(i + 4) * 6.28;
      g.add(m);
    });

    // ---- the Christmas tree, in the middle
    const tx = -0.06, tz = 0.14, ty = groundY(tx, tz) - 0.01, th = 0.6;
    const treeGeo = firGeometry(th, 0.24, 7, 0.25, 42, new THREE.Color('#0f3a24'), new THREE.Color('#2f6b3d'));
    const tree = new THREE.Mesh(treeGeo, firMat);
    tree.position.set(tx, ty, tz);
    g.add(tree);
    // ornaments: glossy baubles in red, gold, silver and deep blue
    const orn = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 14, 10), std(new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.75, envMap: this.env, envMapIntensity: 1.4 })), 34);
    const pal = ['#c8102e', '#d9a520', '#c9ced6', '#1f4fa8', '#b3122a'].map((c) => new THREE.Color(c));
    const M = new THREE.Matrix4();
    for (let i = 0; i < orn.count; i++) {
      const k = hash(i * 3.1);
      const yy = th * (0.2 + 0.68 * k);
      const rad = 0.24 * (1 - 0.78 * ((yy - th * 0.12) / (th * 0.7))) * 0.9 + 0.006;
      const a = i * 2.39996;
      M.makeTranslation(tx + Math.cos(a) * rad, ty + yy, tz + Math.sin(a) * rad);
      orn.setMatrixAt(i, M);
      orn.setColorAt(i, pal[i % pal.length]);
    }
    g.add(orn);
    // fairy lights: tiny warm points in a spiral, twinkling (bright, so the glow picks them up)
    this.lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0065, 8, 6), std(new THREE.MeshBasicMaterial({ color: 0xffffff })), 70);
    for (let i = 0; i < this.lights.count; i++) {
      const k = i / this.lights.count;
      const yy = th * (0.16 + 0.74 * k);
      const rad = 0.24 * (1 - 0.78 * ((yy - th * 0.12) / (th * 0.7))) * 0.98 + 0.008;
      const a = k * Math.PI * 2 * 6.5;
      M.makeTranslation(tx + Math.cos(a) * rad, ty + yy, tz + Math.sin(a) * rad);
      this.lights.setMatrixAt(i, M);
      const c = new THREE.Color(i % 5 === 0 ? '#ffc98a' : '#ffe0b0').multiplyScalar(1.3);
      this.lightBase.push(c);
      this.lights.setColorAt(i, c);
    }
    g.add(this.lights);
    // the star on top
    const star = new THREE.Mesh(starGeometry(0.045, 0.019, 0.012), std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#f2c14e'), emissive: new THREE.Color('#ffb52e'), emissiveIntensity: 1.6, metalness: 0.6, roughness: 0.3, envMap: this.env })));
    star.position.set(tx, ty + th + 0.03, tz);
    g.add(star);
    // presents under the tree
    const giftCols = ['#b3122a', '#1f5a3a', '#e8e2d4', '#2a4fa0'];
    for (let i = 0; i < 4; i++) {
      const a = 0.7 + i * 1.5, rr = 0.2 + 0.03 * hash(i);
      const gx = tx + Math.cos(a) * rr, gz = tz + Math.sin(a) * rr;
      const s = 0.04 + 0.02 * hash(i + 9);
      const box = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.8, s), std(new THREE.MeshStandardMaterial({ color: new THREE.Color(giftCols[i]), roughness: 0.55, envMap: this.env, envMapIntensity: 0.5 })));
      box.position.set(gx, groundY(gx, gz) + s * 0.38, gz);
      box.rotation.y = a;
      g.add(box);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.82, s * 0.2), std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#d9b24c'), metalness: 0.5, roughness: 0.35, envMap: this.env })));
      rib.position.copy(box.position);
      rib.rotation.y = a;
      g.add(rib);
    }

    // ---- tiny skiers gliding down the track
    const jackets = ['#2a5bd7', '#d8dce4', '#c8102e', '#1d2a44'];
    for (let i = 0; i < 4; i++) {
      const sk = new THREE.Group();
      const jm = std(new THREE.MeshStandardMaterial({ color: new THREE.Color(jackets[i]), roughness: 0.6 }));
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.016, 3, 8), jm);
      body.position.y = 0.02;
      body.rotation.x = 0.35;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 8), std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#1a1a1f'), roughness: 0.4 })));
      head.position.set(0, 0.037, 0.006);
      const skiM = std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#202430'), roughness: 0.5 }));
      for (const sx of [-0.005, 0.005]) {
        const ski = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.0015, 0.05), skiM);
        ski.position.set(sx, 0.001, 0);
        sk.add(ski);
      }
      sk.add(body, head);
      sk.userData.phase = i / 4;
      this.skiers.push(sk);
      g.add(sk);
    }

    // ---- a white deer, standing quietly
    const deer = new THREE.Group();
    const fur = std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#f1efea'), roughness: 0.7 }));
    const bodyD = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.04, 4, 10), fur);
    bodyD.rotation.z = Math.PI / 2;
    bodyD.position.y = 0.055;
    const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.03, 3, 8), fur);
    neck.position.set(0.035, 0.08, 0);
    neck.rotation.z = -0.6;
    const headD = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.014, 3, 8), fur);
    headD.position.set(0.05, 0.1, 0);
    headD.rotation.z = Math.PI / 2 - 0.3;
    deer.add(bodyD, neck, headD);
    for (const [lx, lz] of [[-0.025, -0.01], [-0.025, 0.01], [0.025, -0.01], [0.025, 0.01]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.0025, 0.045, 6), fur);
      leg.position.set(lx, 0.022, lz);
      deer.add(leg);
    }
    const antlerM = std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#d8cbb4'), roughness: 0.6 }));
    for (const s of [-1, 1]) {
      const an = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0016, 0.03, 5), antlerM);
      an.position.set(0.048, 0.122, s * 0.006);
      an.rotation.set(s * 0.4, 0, -0.3);
      deer.add(an);
    }
    const dx = 0.36, dz = 0.34;
    deer.position.set(dx, groundY(dx, dz) - 0.003, dz);
    deer.rotation.y = 2.4;
    deer.scale.setScalar(1.1);
    g.add(deer);

    // ---- the base: dark walnut with a gold band, under the glass
    const wood = std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#3a2418'), roughness: 0.42, metalness: 0.05, envMap: this.env, envMapIntensity: 0.8 }));
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.7, 0.24, 64), wood);
    base.position.y = -0.97;
    g.add(base);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.018, 12, 80), std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#d6a84a'), metalness: 0.9, roughness: 0.22, envMap: this.env, envMapIntensity: 1.3 })));
    band.rotation.x = Math.PI / 2;
    band.position.y = -0.86;
    g.add(band);

    // ---- the glass: physically based, clear, refracting what is inside
    const glass = std(new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: 0.02, transmission: 1, thickness: 0.12, ior: 1.46,
      envMap: this.env, envMapIntensity: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.05, specularIntensity: 0.8, transparent: true,
    }));
    glass.depthWrite = false; // so the snow inside is not hidden behind the glass's front face
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), glass);
    shell.renderOrder = 5;
    g.add(shell);

    // ---- snow: flakes that fall, settle, and swirl up when the globe is shaken
    this.N = compact ? 900 : 1600;
    this.p = new Float32Array(this.N * 3);
    this.v = new Float32Array(this.N * 3);
    this.rest = new Uint8Array(this.N);
    const size = new Float32Array(this.N), glint = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) {
      this.spawn(i, true);
      size[i] = 0.016 + 0.024 * Math.pow(hash(i * 1.7), 2);
      glint[i] = hash(i * 9.1);
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    this.snowGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.snowGeo.setAttribute('aGlint', new THREE.BufferAttribute(glint, 1));
    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false,
      uniforms: { uW: { value: 0 }, uPx: { value: renderer.getPixelRatio() * renderer.domElement.height * 0.9 }, uTime: { value: 0 } },
    });
    const flakes = new THREE.Points(this.snowGeo, this.snowMat);
    flakes.frustumCulled = false;
    flakes.renderOrder = 6;
    g.add(flakes);
  }

  /** a flake anywhere in the globe (start) or drifting in from the top (later) */
  private spawn(i: number, anywhere: boolean) {
    for (let k = 0; k < 8; k++) {
      const x = (Math.random() * 2 - 1) * 0.8, z = (Math.random() * 2 - 1) * 0.8;
      const y = anywhere ? groundY(x, z) + 0.02 + Math.random() * 1.1 : 0.55 + Math.random() * 0.3;
      if (x * x + y * y + z * z < 0.84 * 0.84 && y > groundY(x, z)) {
        this.p.set([x, y, z], i * 3);
        this.v.set([0, 0, 0], i * 3);
        this.rest[i] = 0;
        return;
      }
    }
  }

  /** a shake: a drag or a tap on the globe (0..1) */
  shake(amount: number) {
    this.shakeE = Math.min(1.5, this.shakeE + amount);
  }

  /**
   * One step. spin = how fast the globe is turning (object space, rad/s): the water inside lags
   * behind the glass, so the flakes swirl the other way.
   */
  update(dt: number, spin: THREE.Vector3, calm: boolean) {
    if (!this.group.visible) return;
    this.time += dt;
    this.snowMat.uniforms.uTime.value = this.time;
    this.domeMat.uniforms.uTime.value = this.time;
    const p = this.p, v = this.v;
    const sp = Math.min(3, spin.length());
    this.shakeE += sp * dt * 1.2;
    const lift = Math.min(1, this.shakeE);
    this.shakeE *= Math.exp(-dt * 1.4);
    const k = calm ? 0.5 : 1;
    let resting = 0;
    for (let i = 0; i < this.N; i++) {
      const o = i * 3;
      let x = p[o], y = p[o + 1], z = p[o + 2];
      if (this.rest[i]) {
        resting++;
        // a shake lifts settled snow back into the water
        if (lift > 0.15 && Math.random() < lift * dt * 6) {
          this.rest[i] = 0;
          v[o] = (Math.random() - 0.5) * 0.5 * lift * k;
          v[o + 1] = (0.25 + Math.random() * 0.6) * lift * k;
          v[o + 2] = (Math.random() - 0.5) * 0.5 * lift * k;
        }
        continue;
      }
      // the water lags the turning glass: swirl = -spin x p; gentle turbulence; slow sinking
      const sx = -(spin.y * z - spin.z * y), sy = -(spin.z * x - spin.x * z), sz = -(spin.x * y - spin.y * x);
      v[o] += (sx * 1.6 + 0.02 * Math.sin(this.time * 0.7 + i)) * dt * k;
      v[o + 1] += (sy * 1.6 - 0.11) * dt;
      v[o + 2] += (sz * 1.6 + 0.02 * Math.cos(this.time * 0.6 + i * 1.3)) * dt * k;
      const drag = Math.exp(-dt * 2.4);
      v[o] *= drag; v[o + 1] *= drag; v[o + 2] *= drag;
      x += v[o] * dt; y += v[o + 1] * dt; z += v[o + 2] * dt;
      // the glass
      const r = Math.sqrt(x * x + y * y + z * z);
      if (r > 0.86) {
        const s = 0.86 / r;
        x *= s; y *= s; z *= s;
        const dot = (v[o] * x + v[o + 1] * y + v[o + 2] * z) / (r * s);
        if (dot > 0) {
          v[o] -= (x / 0.86) * dot * 1.5; v[o + 1] -= (y / 0.86) * dot * 1.5; v[o + 2] -= (z / 0.86) * dot * 1.5;
        }
      }
      // the ground: the flake settles there
      const gy = groundY(x, z) + 0.004;
      if (y < gy) {
        y = gy;
        this.rest[i] = 1;
        v[o] = v[o + 1] = v[o + 2] = 0;
      }
      p[o] = x; p[o + 1] = y; p[o + 2] = z;
    }
    // a few flakes keep drifting down even in a still globe
    const want = Math.floor((calm ? 6 : 10) * dt * 60 * 0.3 + Math.random());
    for (let n = 0; n < want && resting > this.N * 0.3; n++) {
      const i = Math.floor(Math.random() * this.N);
      if (this.rest[i]) this.spawn(i, false);
    }
    (this.snowGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // fairy lights twinkle softly
    const c = new THREE.Color();
    for (let i = 0; i < this.lights.count; i++) {
      const tw = 0.65 + 0.35 * Math.sin(this.time * (0.6 + hash(i) * 1.4) + i * 2.1);
      this.lights.setColorAt(i, c.copy(this.lightBase[i]).multiplyScalar(tw));
    }
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;

    // skiers glide down the track, one after another, and start again at the top
    this.skiers.forEach((sk) => {
      const ph = (this.time / 16 + sk.userData.phase) % 1;
      const z = -0.62 + ph * 1.25;
      const x = trackX(z);
      sk.position.set(x, groundY(x, z) + 0.008, z);
      const dz = 0.01, dxp = trackX(z + dz) - x;
      sk.rotation.y = Math.atan2(dxp, dz);
      const vis = smooth(0, 0.06, ph) * smooth(1, 0.92, ph);
      sk.scale.setScalar(Math.max(0.001, vis));
    });
  }

  private fading = true;
  setWeight(w: number, dt = 0.016) {
    super.setWeight(w, dt);
    this.snowMat.uniforms.uW.value = w;
    this.domeMat.uniforms.uW.value = w;
    // see-through only while it fades in or out: fully there, everything is opaque, so the
    // glass's transmission pass sees (and refracts) the whole scene inside it
    const fading = w < 0.999;
    if (fading !== this.fading) {
      this.fading = fading;
      [...this.std, this.domeMat].forEach((m) => {
        m.transparent = fading;
        m.needsUpdate = true;
      });
    }
    this.std.forEach((m) => (m.opacity = w));
  }

  dispose() {
    super.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.std.forEach((m) => m.dispose());
    this.snowMat.dispose();
    this.domeMat.dispose();
    this.env.dispose();
  }
}
