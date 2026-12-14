import * as THREE from 'three';
import { Creature } from './creature';
import { NOISE } from './shaders/chunks';

/**
 * Fireplace: a small, calm wood fire held in a dark smoky-glass ball. Minimal and cozy:
 * three split logs on a bed of embers, a few flame tongues, sparks drifting up, and the
 * firelight flickering over the bark and the inside of the glass.
 *
 * Everything is drawn with its own shaders (no scene lights), so it stays cheap and the
 * light is exactly the fire's:
 *  - flames: camera-facing quads, an upward-scrolling noise shaped into a tongue and coloured
 *    by temperature (deep red at the edges, orange, yellow, a white-gold core), added on top
 *  - logs: charred bark lit by the flicker, with cracks glowing from below
 *  - embers: an ash bed whose coals breathe slowly
 *  - glass: a dark warm interior behind, a clear front with a soft window reflection
 *
 * Units: 1 = the ball's radius; the group sits inside the orb's group, so it turns with it.
 */

const FLAME_VERT = /* glsl */ `
varying vec2 vUv;
void main(){
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FLAME_FRAG = /* glsl */ `
${NOISE}
uniform float uW, uFT, uSeed, uFlick, uCalm;
varying vec2 vUv;
void main(){
  float y = vUv.y;
  float x = (vUv.x - 0.5) * 2.0;
  float t = uFT * mix(1.0, 0.6, uCalm);
  // turbulence rising through the tongue: slow big licks, finer flicker on top
  float n1 = snoise(vec2(x * 1.6 + uSeed, y * 2.2 - t * 1.25));
  float n2 = snoise(vec2(x * 3.8 - uSeed, y * 4.6 - t * 2.3));
  float n = n1 * 0.65 + n2 * 0.35;
  // a tongue: wide at the base, tapering, swaying more the higher it reaches
  float sway = (n1 * 0.22 + 0.06 * sin(t * 1.3 + uSeed)) * y * y;
  float w = mix(0.88, 0.04, pow(y, 0.85)) * (0.92 + 0.12 * n2);
  float body = 1.0 - smoothstep(w * 0.35, w, abs(x - sway));
  body *= smoothstep(0.0, 0.07, y);                                       // rooted in the embers
  body *= 1.0 - smoothstep(0.42, 0.98, y + n * 0.22 - 0.06 * uFlick);     // licks break off at the top
  // temperature: hottest low in the middle
  float T = clamp(body * (1.15 - y * 0.95) + n * 0.12, 0.0, 1.0);
  vec3 c = mix(vec3(0.45, 0.04, 0.0), vec3(1.0, 0.32, 0.04), smoothstep(0.08, 0.45, T));
  c = mix(c, vec3(1.0, 0.66, 0.22), smoothstep(0.42, 0.72, T));
  c = mix(c, vec3(1.0, 0.92, 0.72), smoothstep(0.72, 0.98, T));
  // a hint of blue where the gas first burns, right at the wood
  c += vec3(0.08, 0.12, 0.45) * body * (1.0 - smoothstep(0.02, 0.12, y)) * (1.0 - abs(x)) * 0.5;
  float a = body * smoothstep(0.0, 0.25, T);
  gl_FragColor = vec4(c * a * (0.62 + 0.3 * uFlick) * uW, 1.0);
}`;

const LOG_VERT = /* glsl */ `
varying vec3 vP;   // position in the fire's space
varying vec3 vN;
varying vec2 vUv;
varying float vCap;
void main(){
  vUv = uv;
  vCap = abs(normal.y) > 0.9 ? 1.0 : 0.0;            // the cut ends (cylinder caps)
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const LOG_FRAG = /* glsl */ `
${NOISE}
uniform float uW, uFT, uFlick, uSeed;
uniform mat4 uToFire;      // world -> fire group space
uniform vec3 uFirePos;     // the heart of the fire, in fire space
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
varying float vCap;
void main(){
  vec3 p = (uToFire * vec4(vP, 1.0)).xyz;
  vec3 n = normalize(mat3(uToFire) * vN);
  // bark: deep vertical furrows, charred toward the fire
  float furrow = snoise(vec2(vUv.x * 14.0 + uSeed, vUv.y * 2.2)) * 0.7 + snoise(vec2(vUv.x * 30.0, vUv.y * 5.0 + uSeed)) * 0.3;
  vec3 bark = mix(vec3(0.07, 0.045, 0.03), vec3(0.2, 0.13, 0.08), smoothstep(-0.5, 0.6, furrow));
  float heat = smoothstep(0.55, 0.05, length(p - uFirePos));          // close to the fire
  float under = smoothstep(0.2, -0.6, n.y);                            // the side facing the embers
  bark = mix(bark, vec3(0.03, 0.025, 0.02), clamp(heat * 0.9 + under * 0.4, 0.0, 0.95));
  // the cut ends: pale growth rings, blackened at the rim
  if (vCap > 0.5){
    float rr = length(vUv - 0.5) * 2.0;
    float rings = 0.5 + 0.5 * sin(rr * 38.0 + snoise(vUv * 6.0 + uSeed) * 2.0);
    bark = mix(vec3(0.55, 0.4, 0.26), vec3(0.42, 0.29, 0.18), rings) * (1.0 - smoothstep(0.7, 1.0, rr) * 0.85);
    bark = mix(bark, vec3(0.04, 0.03, 0.02), heat * 0.6);
  }
  // firelight: one warm, flickering source, soft falloff, wrapped a little
  vec3 Lv = uFirePos + vec3(0.0, 0.08, 0.0) - p;
  float d = length(Lv);
  float diff = clamp((dot(n, Lv / d) + 0.35) / 1.35, 0.0, 1.0);
  vec3 lightC = vec3(1.0, 0.55, 0.22) * (0.8 + 0.4 * uFlick);
  vec3 col = bark * (0.04 + diff * lightC * 3.0 / (1.0 + d * d * 7.0));
  // glowing cracks in the char: thin seams of orange, breathing slowly, strongest underneath
  float seam = 1.0 - smoothstep(0.0, 0.07, abs(snoise(vec2(vUv.x * 18.0 + uSeed, vUv.y * 5.0))));
  float breathe = 0.6 + 0.4 * snoise(vec2(vUv.y * 2.0 + uSeed, uFT * 0.25));
  col += vec3(1.0, 0.36, 0.06) * seam * clamp(heat * 1.2 + under * 0.5, 0.0, 1.0) * breathe * (0.55 + 0.45 * uFlick) * 0.9;
  gl_FragColor = vec4(col * uW, uW);
}`;

const EMBER_FRAG = /* glsl */ `
${NOISE}
uniform float uW, uFT, uFlick;
varying vec2 vUv;
void main(){
  vec2 q = (vUv - 0.5) * 2.0;
  float r = length(q);
  // the coals: lumps of ember in grey ash, each glowing and dimming at its own slow pace
  float lumps = snoise(q * 6.0) * 0.6 + snoise(q * 15.0 + 3.0) * 0.4;
  float live = smoothstep(0.1, 0.5, lumps) * (1.0 - smoothstep(0.25, 0.8, r));
  float pulse = 0.55 + 0.45 * snoise(q * 4.0 + vec2(uFT * 0.12, -uFT * 0.09));
  vec3 ash = mix(vec3(0.07, 0.065, 0.06), vec3(0.22, 0.2, 0.19), smoothstep(-0.3, 0.5, snoise(q * 22.0)));
  ash *= 0.4 + 0.9 * (1.0 - smoothstep(0.0, 0.9, r)) * (0.7 + 0.3 * uFlick);   // lit by the fire above
  vec3 glow = mix(vec3(0.55, 0.06, 0.0), vec3(1.0, 0.45, 0.08), pulse * live);
  vec3 col = mix(ash, glow * 1.4, live * pulse);
  float a = 1.0 - smoothstep(0.82, 1.0, r);
  gl_FragColor = vec4(col * uW, a * uW);
}`;

const SPARK_VERT = /* glsl */ `
attribute float aLife;
uniform float uPx;
varying float vLife;
void main(){
  vLife = aLife;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, (0.008 + 0.006 * aLife) * uPx / max(-mv.z, 0.1));
}`;
const SPARK_FRAG = /* glsl */ `
uniform float uW;
varying float vLife;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d) * vLife;
  vec3 c = mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.8, 0.45), vLife);
  gl_FragColor = vec4(c * a * uW, 1.0);
}`;

const GLASS_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vWp;
varying vec3 vObj;
void main(){
  vObj = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWp = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const GLASS_FRAG = /* glsl */ `
uniform float uW, uFlick;
uniform float uBack;   // 1 = the inside wall behind the fire, 0 = the front glass
varying vec3 vN;
varying vec3 vWp;
varying vec3 vObj;
void main(){
  vec3 V = normalize(cameraPosition - vWp);
  vec3 N = normalize(vN);
  if (uBack > 0.5){
    // the dark, smoky inside of the glass: warm where the fire lights it, deep brown elsewhere
    vec3 rel = vObj - vec3(0.0, -0.35, 0.0);
    float lit = exp(-dot(rel, rel) * 3.2);
    vec3 c = vec3(0.018, 0.011, 0.008) + vec3(0.32, 0.12, 0.035) * lit * (0.7 + 0.4 * uFlick);
    gl_FragColor = vec4(c * uW, 0.97 * uW);
    return;
  }
  // the front: clear glass. Reflects a soft window (Fresnel, strongest at the rim), and the fire's
  // own glow softly on its inner face, low in the ball
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fr = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  vec3 wc = normalize(vec3(-0.55, 0.5, 0.67));
  vec3 wu = normalize(cross(vec3(0.0, 1.0, 0.0), wc));
  vec3 wv = cross(wc, wu);
  float wf = dot(R, wc);
  vec2 q = vec2(dot(R, wu), dot(R, wv)) / max(wf, 0.2);
  float win = smoothstep(0.2, 0.1, abs(q.x)) * smoothstep(0.42, 0.28, abs(q.y)) * step(0.0, wf);
  vec3 refl = vec3(0.04, 0.035, 0.04) + vec3(1.0, 0.98, 0.95) * win * 2.2;
  vec3 c = refl * fr;
  // the fire mirrored faintly in the glass near the rim, low down (Fresnel-weighted, never a wash)
  float inner = smoothstep(0.2, -0.6, vObj.y) * fr;
  c += vec3(1.0, 0.45, 0.12) * inner * 0.5 * (0.7 + 0.3 * uFlick);
  float a = clamp(fr * 0.9 + 0.04 + win * fr * 1.2, 0.0, 1.0);
  gl_FragColor = vec4(c * uW / max(a, 0.05), a * uW);
}`;

type Uniforms = Record<string, { value: unknown }>;

export class Fireplace extends Creature {
  private ft = { value: 0 };
  private flick = { value: 1 };
  private calmU = { value: 0 };
  private flames = new THREE.Group();
  private toFire = { value: new THREE.Matrix4() };
  private sparks: THREE.Points;
  private sp: { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number }[] = [];
  private spPos: Float32Array;
  private spLife: Float32Array;
  private flickS = 1;
  private flickTarget = 1;
  private flickTimer = 0;
  private gust = 0;
  private hearthScale = 1;
  private hearthY = 0;

  constructor(U: Uniforms, renderer: THREE.WebGLRenderer, compact: boolean) {
    super(U);
    const g = this.group;
    const shared = { uFT: this.ft, uFlick: this.flick };
    // the hearth (bed, logs, flames) is built small and scaled up as one, sitting low in the ball
    const hearth = new THREE.Group();
    const HS = 1.4;
    hearth.scale.setScalar(HS);
    hearth.position.y = 0.11;
    const firePos = new THREE.Vector3(0, -0.36 * HS + 0.11, 0); // the heart of the fire, in the ball's space

    // the inside wall behind everything, then the bed, logs, flames, sparks, and the front glass
    const sphere = new THREE.SphereGeometry(0.985, 64, 48);
    this.add(sphere, GLASS_VERT, GLASS_FRAG, 1, { ...shared, uBack: { value: 1 } }, { side: THREE.BackSide, depthWrite: false });

    const bed = this.add(new THREE.CircleGeometry(0.42, 48), FLAME_VERT, EMBER_FRAG, 2, { ...shared }, { depthWrite: true });
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(0, -0.47, 0);
    g.remove(bed);
    hearth.add(bed);

    // three split logs: two lying crossed, one leaning on them
    const logs: [number, number, number, number, number, number, number][] = [
      // x, y, z, rotX, rotY, rotZ, radius
      [-0.02, -0.41, 0.04, 0, 0.5, Math.PI / 2, 0.062],
      [0.02, -0.38, -0.03, 0, -0.65, Math.PI / 2, 0.058],
      [0.08, -0.29, 0.06, 0.25, 2.2, 1.05, 0.05],
    ];
    logs.forEach(([x, y, z, rx, ry, rz, r], i) => {
      const geo = new THREE.CylinderGeometry(r, r * 1.08, 0.56, 22, 1);
      const m = this.add(geo, LOG_VERT, LOG_FRAG, 3, { ...shared, uSeed: { value: i * 3.7 }, uToFire: this.toFire, uFirePos: { value: firePos } }, {
        depthWrite: true, transparent: false,
      });
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      g.remove(m);
      hearth.add(m);
    });

    // flame tongues: a tall one in the middle, two smaller beside it, one low at the back
    const tongues: [number, number, number, number, number][] = [
      // x, z, height, width, seed
      [0.0, 0.0, 0.58, 0.3, 0.0],
      [-0.1, 0.03, 0.34, 0.22, 4.1],
      [0.11, -0.02, 0.3, 0.2, 8.3],
      [0.03, -0.08, 0.22, 0.26, 12.7],
    ];
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.translate(0, 0.5, 0);
    tongues.forEach(([x, z, h, w, seed]) => {
      const m = this.add(plane, FLAME_VERT, FLAME_FRAG, 4, { ...shared, uSeed: { value: seed }, uCalm: this.calmU }, {
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      g.remove(m);
      m.position.set(x, -0.43, z);
      m.scale.set(w, h, 1);
      this.flames.add(m);
    });
    hearth.add(this.flames);
    g.add(hearth);
    this.hearthScale = HS;
    this.hearthY = hearth.position.y;

    // sparks: a few at a time, drifting up and winking out
    const N = compact ? 28 : 48;
    this.spPos = new Float32Array(N * 3);
    this.spLife = new Float32Array(N);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.spPos, 3));
    sg.setAttribute('aLife', new THREE.BufferAttribute(this.spLife, 1));
    for (let i = 0; i < N; i++) this.sp.push({ p: new THREE.Vector3(0, -2, 0), v: new THREE.Vector3(), life: 0, max: 1 });
    this.sparks = this.addPoints(sg, SPARK_VERT, SPARK_FRAG, 5, {
      uPx: { value: renderer.getPixelRatio() * renderer.domElement.height * 0.9 },
    });

    this.add(sphere, GLASS_VERT, GLASS_FRAG, 7, { ...shared, uBack: { value: 0 } }, { side: THREE.FrontSide, depthWrite: false });
  }

  /** a touch stirs the fire: a puff of air, a flare, a shower of sparks */
  stir(strength: number) {
    this.gust = Math.min(1.5, this.gust + strength);
    let n = Math.round(6 + 10 * strength);
    for (const s of this.sp) {
      if (n <= 0) break;
      if (s.life <= 0) {
        this.spawn(s, 1.4);
        n--;
      }
    }
  }

  private spawn(s: { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number }, kick = 1) {
    s.p.set((Math.random() - 0.5) * 0.26, -0.36 * this.hearthScale + this.hearthY + Math.random() * 0.15, (Math.random() - 0.5) * 0.2);
    s.v.set((Math.random() - 0.5) * 0.08, (0.18 + Math.random() * 0.22) * kick, (Math.random() - 0.5) * 0.08);
    s.max = 1.2 + Math.random() * 1.6;
    s.life = s.max;
  }

  /** dt in seconds; camLocal = the camera in this group's space (flames turn to face it) */
  update(dt: number, camLocal: THREE.Vector3, calm: boolean) {
    const k = calm ? 0.6 : 1;
    this.ft.value = (this.ft.value + dt * k) % 1000;
    this.calmU.value = calm ? 1 : 0;
    // flicker: a smooth wander to a new brightness every fraction of a second, eased (never a strobe)
    this.flickTimer -= dt;
    if (this.flickTimer <= 0) {
      this.flickTimer = 0.08 + Math.random() * 0.22;
      this.flickTarget = 0.82 + Math.random() * 0.3 + this.gust * 0.25;
    }
    this.flickS += (this.flickTarget - this.flickS) * (1 - Math.exp(-dt * (calm ? 5 : 9)));
    this.flick.value = this.flickS;
    this.gust *= Math.exp(-dt * 1.5);
    // flames face the camera, turning about the vertical only, so they always stand upright
    const cx = camLocal.x / this.hearthScale, cz = camLocal.z / this.hearthScale;
    this.flames.children.forEach((m) => (m.rotation.y = Math.atan2(cx - m.position.x, cz - m.position.z)));
    this.group.updateMatrixWorld(true);
    this.toFire.value.copy(this.group.matrixWorld).invert();
    // sparks
    const rate = (calm ? 1.2 : 2.6) + this.gust * 8;
    for (let i = 0; i < this.sp.length; i++) {
      const s = this.sp[i];
      if (s.life <= 0) {
        if (Math.random() < rate * dt / 4) this.spawn(s);
      } else {
        s.life -= dt;
        s.v.y -= 0.02 * dt;                              // buoyancy fades as they cool
        s.v.x += (Math.random() - 0.5) * 0.25 * dt;      // and the warm air jostles them
        s.v.z += (Math.random() - 0.5) * 0.25 * dt;
        s.p.addScaledVector(s.v, dt * k);
        if (s.p.length() > 0.9) s.life = 0;              // never through the glass
      }
      const alive = s.life > 0;
      this.spPos[i * 3] = alive ? s.p.x : 0;
      this.spPos[i * 3 + 1] = alive ? s.p.y : -5;
      this.spPos[i * 3 + 2] = alive ? s.p.z : 0;
      this.spLife[i] = alive ? Math.pow(s.life / s.max, 0.7) * (0.6 + 0.4 * Math.random()) : 0;
    }
    (this.sparks.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.sparks.geometry.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
  }
}
