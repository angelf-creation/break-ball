import * as THREE from 'three';
import { Creature } from './creature';

/**
 * Mom's Lamp: the owner's mother's lamp (photos and a video in Inspiration/IMG_8891-8898),
 * held in a glass ball. A dome of clear glass beads sits on a white lace frame around one warm
 * bulb, on a thin white stand, in a dark kitchen.
 *  - every bead is a small ball lens: it is ray-traced in its fragment shader (in through the
 *    front, out through the back, Snell at both faces), so each one holds a tiny, upside-down
 *    bulb, with dark edges where the ray leaves past the light - as in the close-up photos
 *  - the white frame between the beads has a hole under each bead; its hole rims catch the bulb
 *  - a touch presses the beads under the finger in; they spring back and wobble (the material's
 *    glass chime plays), and the bulb glows a little warmer; holding the breath brightens it
 * Units: 1 = the ball's radius. Everything is traced in this group's own space.
 */

const RB = 0.3;    // the bulb
const RF = 0.44;   // the lace frame the beads sit on
const RS = 0.585;  // bead centres

// ---- shared GLSL: the light, the kitchen, the frame ----
const ENV = (n: number) => /* glsl */ `
uniform float uBulb;          // bulb brightness (breath, hold, touch)
uniform vec4 uDirs[${n}];     // bead directions (xyz) and the cosine of each frame hole (w)
const float RB = ${RB.toFixed(3)};
const float RF = ${RF.toFixed(3)};
// like a real filament: deep amber while it warms up, a cosy warm white when fully on
vec3 bulbCol(){ float t = clamp(uBulb, 0.0, 1.0); return mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.84, 0.64), t * t) * uBulb; }
// switched off, only a dim, cool light from the window reaches the lamp
float offAmt(){ return 1.0 - clamp(uBulb * 1.6, 0.0, 1.0); }
// the dark kitchen around the lamp: warm black, the wooden table below catching the light
vec3 room(vec3 d){
  vec3 c = vec3(0.016, 0.012, 0.009) + vec3(0.012, 0.01, 0.008) * smoothstep(-0.1, 0.8, d.y);
  c += vec3(0.07, 0.038, 0.016) * smoothstep(-0.15, -0.7, d.y) * uBulb;
  c += vec3(0.03, 0.036, 0.05) * smoothstep(-0.4, 0.9, d.y) * offAmt();
  return c;
}
// how far a direction is from the nearest frame hole: max cosine over the holes
float holes(vec3 n, out float rimW){
  float best = -1.0; rimW = 1.0;
  for (int i = 0; i < ${n}; i++) {
    float k = dot(n, uDirs[i].xyz);
    if (k > best) { best = k; rimW = uDirs[i].w; }
  }
  return best;
}
// the soft halo of the bulb along a ray (closest approach)
vec3 halo(vec3 o, vec3 d){
  float t = max(-dot(o, d), 0.0);
  float m = length(o + d * t);
  return bulbCol() * 0.36 * exp(-max(m - RB, 0.0) * 6.0);
}
// the bulb: frosted, brightest face-on, a touch warmer at its edge
vec3 bulbAt(vec3 p, vec3 d){
  vec3 n = normalize(p);
  float f = clamp(dot(n, -d), 0.0, 1.0);
  // a soft hot spot where the filament sits behind the frosting
  return bulbCol() * (mix(vec3(0.85, 0.68, 0.46), vec3(1.08, 1.0, 0.88), f * f) + vec3(0.35, 0.3, 0.22) * pow(f, 12.0))
       + vec3(0.2, 0.21, 0.24) * (0.45 + 0.55 * f) * offAmt();
}
// everything a ray leaving a bead can meet: the frame (with its holes), the bulb, the room
vec3 world(vec3 o, vec3 d){
  float b = dot(o, d);
  if (dot(o, o) > RF * RF) {
    float h = b * b - (dot(o, o) - RF * RF);
    if (h > 0.0) {
      float t = -b - sqrt(h);
      if (t > 0.0) {
        vec3 p = o + d * t;
        vec3 n = p / RF;
        float w; float k = holes(n, w);
        if (k < w) {
          // painted white metal, seen from outside: lit by the room, its hole rims by the bulb
          float rimLit = smoothstep(w - 0.007, w, k);
          return vec3(0.075, 0.07, 0.065) * (0.35 + 0.4 * uBulb) + vec3(0.11, 0.115, 0.13) * offAmt() + bulbCol() * 0.7 * rimLit + room(d) * 0.5;
        }
        o = p;
        b = dot(o, d);
      }
    }
  }
  float h = b * b - (dot(o, o) - RB * RB);
  if (h > 0.0) {
    float t = -b - sqrt(h);
    if (t > 0.0) return bulbAt(o + d * t, d);
  }
  return room(d) + halo(o, d);
}
`;

const BEAD_VERT = /* glsl */ `
attribute vec3 iCenter;
attribute vec3 iOff;
attribute float iRad;
attribute float iSeed;
varying vec3 vP;
varying vec3 vC;
varying float vR;
varying float vSeed;
void main(){
  vC = iCenter + iOff;
  vR = iRad;
  vSeed = iSeed;
  vP = vC + position * iRad;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
}`;

const beadFrag = (n: number) => /* glsl */ `
uniform float uW;
uniform vec3 uCam;
${ENV(n)}
varying vec3 vP;
varying vec3 vC;
varying float vR;
varying float vSeed;
float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main(){
  vec3 rd = normalize(vP - uCam);
  vec3 n = normalize(vP - vC);
  float ndv = clamp(dot(-rd, n), 0.0, 1.0);
  // in through the front face
  vec3 r1 = refract(rd, n, 1.0 / 1.5);
  vec3 oc = vP - vC;
  vec3 p2 = vP + r1 * (-2.0 * dot(oc, r1));
  vec3 n2 = normalize(p2 - vC);
  // out through the back face, or reflected once inside if it can't get out
  vec3 r2 = refract(r1, -n2, 1.5);
  vec3 through;
  if (dot(r2, r2) < 1e-4) {
    vec3 r3 = reflect(r1, -n2);
    vec3 p3 = p2 + r3 * (-2.0 * dot(p2 - vC, r3));
    through = world(p3, refract(r3, -normalize(p3 - vC), 1.5)) * 0.55;
  } else {
    through = world(p2, r2);
  }
  // clear acrylic: a faint warm body, a little darker through the thick middle of big beads
  through *= mix(vec3(1.0), vec3(0.93, 0.95, 0.97), smoothstep(0.12, 0.16, vR) * ndv);
  // a few beads carry fine bubbles from the casting (seen in the photos): sparse bright specks
  if (vSeed > 0.72) {
    vec3 q = floor((p2 - vC) / vR * 26.0);
    float s = step(0.985, hash(q + vSeed * 17.0));
    through += bulbCol() * s * 0.5 * smoothstep(0.2, 0.7, ndv);
  }
  // the outer face reflects the bulb-lit room (Fresnel for n = 1.5)
  vec3 rr = reflect(rd, n);
  float fr = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 refl = room(rr) + halo(vP, rr);
  vec3 col = mix(through, refl, fr);
  gl_FragColor = vec4(col, uW);
}`;

const PLAIN_VERT = /* glsl */ `
varying vec3 vP;
varying vec3 vN;
void main(){
  vP = position;
  vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const bulbFrag = (n: number) => /* glsl */ `
uniform float uW;
uniform vec3 uCam;
${ENV(n)}
varying vec3 vP;
void main(){
  vec3 d = normalize(vP - uCam);
  gl_FragColor = vec4(bulbAt(vP, d), uW);
}`;

const frameFrag = (n: number) => /* glsl */ `
uniform float uW;
uniform vec3 uCam;
${ENV(n)}
varying vec3 vP;
void main(){
  vec3 nn = normalize(vP);
  float w; float k = holes(nn, w);
  if (k > w) discard;
  float rimLit = smoothstep(w - 0.007, w, k);
  vec3 d = normalize(vP - uCam);
  vec3 col = vec3(0.075, 0.07, 0.065) * (0.35 + 0.4 * uBulb) + vec3(0.11, 0.115, 0.13) * offAmt() + bulbCol() * 0.7 * rimLit + room(d) * 0.5;
  gl_FragColor = vec4(col, uW);
}`;

// the stand: painted white tube, lit by the bulb above it
const metalFrag = (n: number) => /* glsl */ `
uniform float uW;
uniform vec3 uCam;
${ENV(n)}
varying vec3 vP;
varying vec3 vN;
void main(){
  vec3 N = normalize(vN);
  vec3 L = normalize(-vP);
  float dist = length(vP);
  float diff = max(dot(N, L), 0.0);
  vec3 V = normalize(uCam - vP);
  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 24.0);
  vec3 col = vec3(0.82, 0.8, 0.77) * (0.12 + 0.1 * max(N.y, 0.0) + diff * 1.1 / (1.0 + 1.5 * dist * dist)) * uBulb + bulbCol() * spec * 0.25;
  col += vec3(0.07, 0.08, 0.1) * (0.35 + 0.65 * max(N.y, 0.0)) * offAmt();
  gl_FragColor = vec4(col, uW);
}`;

// behind it all: the dark kitchen, light spilling on the wall, the table catching it
const BACK_VERT = /* glsl */ `
varying vec2 vQ;
void main(){
  vQ = position.xy / 0.985;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BACK_FRAG = /* glsl */ `
uniform float uW;
uniform float uBulb;
varying vec2 vQ;
void main(){
  vec2 q = vQ;
  vec3 c = vec3(0.014, 0.011, 0.008);
  float on = clamp(uBulb, 0.0, 1.2);
  c += vec3(1.0, 0.72, 0.44) * (0.2 * exp(-dot(q, q) * 1.7) + 0.05 * exp(-dot(q, q) * 0.5)) * on;
  c += vec3(0.02, 0.024, 0.034) * (1.0 - clamp(uBulb * 1.6, 0.0, 1.0));
  c += vec3(0.08, 0.045, 0.02) * smoothstep(-0.35, -0.85, q.y) * (1.0 - 0.6 * abs(q.x)) * uBulb;
  // no glass ball round it: the kitchen fades out softly at the edge instead of ending in a circle
  gl_FragColor = vec4(c, uW * (1.0 - smoothstep(0.62, 0.99, length(q))));
}`;

type Uniforms = Record<string, { value: unknown }>;

export class MomsLamp extends Creature {
  private camU = { value: new THREE.Vector3(0, 0, 5) };
  private bulbU = { value: 0 };
  private on = false;  // a tap switches the bulb on and off
  private lit = 0;     // how far the filament has warmed up
  private back: THREE.Mesh;
  private dirs: THREE.Vector3[] = [];
  private s: Float32Array;     // how far each bead is pressed in (along its own direction)
  private v: Float32Array;
  private off: Float32Array;
  private offAttr: THREE.InstancedBufferAttribute;
  private glow = 0;
  private tmp = new THREE.Vector3();

  constructor(U: Uniforms, compact: boolean) {
    super(U);
    const N = compact ? 56 : 72;
    // beads: an even spread over the dome (Fibonacci), leaving the bottom cap for the stand
    const centers: number[] = [], rads: number[] = [], seeds: number[] = [];
    const dirU: THREE.Vector4[] = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    const total = Math.round(N / 0.9);
    for (let i = 0; i < total && this.dirs.length < N; i++) {
      const y = 1 - (i + 0.5) * (2 / total);
      if (y < -0.8) continue;
      const r = Math.sqrt(1 - y * y), a = i * golden;
      const d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      const rad = (compact ? 0.15 : 0.13) + Math.random() * 0.03;
      this.dirs.push(d);
      centers.push(d.x * RS, d.y * RS, d.z * RS);
      rads.push(rad);
      seeds.push(Math.random());
      // the frame hole under this bead: a bit smaller than the bead itself
      dirU.push(new THREE.Vector4(d.x, d.y, d.z, Math.cos((rad * 0.56) / RF)));
    }
    const n = this.dirs.length;
    const dirsU = { value: dirU };
    const shared = { uCam: this.camU, uBulb: this.bulbU, uDirs: dirsU };

    // the kitchen behind (painted first, never hides anything)
    this.back = this.add(new THREE.CircleGeometry(0.985, 64), BACK_VERT, BACK_FRAG, 1, { uBulb: this.bulbU },
      { side: THREE.FrontSide, depthTest: false, depthWrite: false });
    // the bulb and the lace frame
    this.add(new THREE.SphereGeometry(RB, 48, 32), PLAIN_VERT, bulbFrag(n), 3, shared, { side: THREE.FrontSide });
    this.add(new THREE.SphereGeometry(RF, 96, 64), PLAIN_VERT, frameFrag(n), 3, shared, { side: THREE.DoubleSide });
    // the stand: a ring under the dome, three legs, a ring at the foot
    const white = (g: THREE.BufferGeometry) => this.add(g, PLAIN_VERT, metalFrag(n), 3, shared, { side: THREE.FrontSide });
    const topY = -0.8 * RS, topR = Math.sqrt(1 - 0.8 * 0.8) * RS * 0.92;
    const footY = -0.86, footR = 0.4;
    const ring = (y: number, r: number, tube: number) => {
      const g = new THREE.TorusGeometry(r, tube, 12, 96);
      g.rotateX(Math.PI / 2);
      g.translate(0, y, 0);
      white(g);
    };
    ring(topY, topR, 0.016);
    ring(footY, footR, 0.02);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.4;
      const p0 = new THREE.Vector3(Math.cos(a) * topR, topY, Math.sin(a) * topR);
      const p1 = new THREE.Vector3(Math.cos(a) * footR, footY, Math.sin(a) * footR);
      const len = p0.distanceTo(p1);
      const g = new THREE.CylinderGeometry(0.012, 0.012, len, 10);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), p0.clone().sub(p1).normalize());
      g.applyQuaternion(q);
      const m = p0.clone().add(p1).multiplyScalar(0.5);
      g.translate(m.x, m.y, m.z);
      white(g);
    }

    // the beads, one instanced draw
    const base = new THREE.SphereGeometry(1, compact ? 24 : 32, compact ? 18 : 24);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('normal', base.getAttribute('normal'));
    g.setAttribute('iCenter', new THREE.InstancedBufferAttribute(new Float32Array(centers), 3));
    g.setAttribute('iRad', new THREE.InstancedBufferAttribute(new Float32Array(rads), 1));
    g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
    this.off = new Float32Array(n * 3);
    this.offAttr = new THREE.InstancedBufferAttribute(this.off, 3);
    this.offAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iOff', this.offAttr);
    g.instanceCount = n;
    this.own(base);
    this.add(g, BEAD_VERT, beadFrag(n), 4, shared, { side: THREE.FrontSide });
    this.s = new Float32Array(n);
    this.v = new Float32Array(n);
  }

  /** A tap switches the lamp on or off; any touch presses the beads under the finger in. */
  stir(strength: number, dir?: THREE.Vector3) {
    if (strength > 0.8) this.on = !this.on;
    else this.glow = Math.min(0.3, this.glow + 0.15 * strength);
    if (!dir) return;
    const d = this.tmp.copy(dir).normalize();
    for (let i = 0; i < this.dirs.length; i++) {
      const k = this.dirs[i].dot(d);
      if (k < 0.8) continue;
      const f = (k - 0.8) / 0.2;
      this.v[i] -= (strength > 0.8 ? 0.9 : 0.35) * strength * f * f;
    }
  }

  /** dt in seconds; camLocal = the camera in this group's space; breath 0..1, hold 0..1 */
  update(dt: number, camLocal: THREE.Vector3, calm: boolean, breath: number, hold: number) {
    this.camU.value.copy(camLocal);
    this.group.updateMatrixWorld(true);
    this.back.lookAt(this.group.localToWorld(this.tmp.copy(camLocal)));
    // the bulb: switched on, the filament warms up over about a second (amber first, then a
    // cosy warm white) and cools a little faster; on, it breathes with the session and glows
    // brighter on hold
    this.lit += ((this.on ? 1 : 0) - this.lit) * (1 - Math.exp(-dt * (this.on ? 2.2 : 3.5)));
    this.glow *= Math.exp(-dt * 1.4);
    const target = this.lit * (1.1 + 0.05 * (breath - 0.5) + 0.45 * hold + this.glow) + 0.08 * hold * (1 - this.lit);
    this.bulbU.value += (target - this.bulbU.value) * (1 - Math.exp(-dt * 6));
    // the beads: a soft spring each, so a press wobbles and settles in about a second
    const k = calm ? 40 : 70, c = calm ? 7 : 6;
    const h = Math.min(dt, 1 / 30);
    for (let i = 0; i < this.dirs.length; i++) {
      this.v[i] += (-k * this.s[i] - c * this.v[i]) * h;
      this.s[i] = Math.max(-0.06, Math.min(0.04, this.s[i] + this.v[i] * h));
      const d = this.dirs[i];
      this.off[i * 3] = d.x * this.s[i];
      this.off[i * 3 + 1] = d.y * this.s[i];
      this.off[i * 3 + 2] = d.z * this.s[i];
    }
    this.offAttr.needsUpdate = true;
  }
}
