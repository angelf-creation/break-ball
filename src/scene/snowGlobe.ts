import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Creature } from './creature';

/**
 * Winter Globe: a real snow globe. Physically based glass (transmission, index of refraction,
 * thickness) over a miniature winter scene modelled in three.js, after the reference video: a
 * snowy ski slope with carved tracks and tiny skiers, snow-laden firs, a white deer, distant
 * snowy mountains under a deep blue sky, and in the middle (where the video had a packet) a
 * lit Christmas tree with ornaments, fairy lights, a gold star and presents. Snow falls inside,
 * settles on the ground, and swirls up again when the globe is shaken (dragged or tapped).
 *
 * It is made to read like a photographed miniature, not a render: cotton-wool snow clumps,
 * figurines, fine glitter in the water and a faint, steady film grain.
 *
 * Units: 1 = the ball's radius; the group sits inside the orb's group, so it turns with it.
 * Lit by its own lights and an environment map made in code (a soft winter-evening room, run
 * through PMREMGenerator), so nothing is downloaded. Lights only affect these standard materials;
 * the rest of the app draws with its own shaders.
 */

const R_IN = 0.93; // the inside of the glass

/** the ground: a slope rising toward the back right, with a ski track carved down it */
function trackX(z: number) {
  return 0.14 * Math.sin(z * 2.3 + 0.7) - 0.3; // down the left side, curving, as in the reference
}
function groundY(x: number, z: number) {
  // a steep hillside rising to the back, so the run faces you as in a diorama shot from the valley
  const slope = 0.78 * smooth(0.6, -0.82, z) * (0.72 + 0.28 * smooth(-0.7, 0.6, x));
  const bumps = 0.022 * Math.sin(x * 7.1 + z * 3.3) * Math.cos(z * 5.7 - x * 2.1) + 0.012 * Math.sin(x * 15 + z * 11);
  const lumps = 0.006 * Math.sin(x * 33 + z * 19) * Math.sin(z * 27 - x * 14) + 0.004 * Math.sin(x * 61 - z * 47) * Math.cos(z * 53 + x * 29);
  return -0.5 + slope + bumps + lumps + trackCut(x, z);
}
/** the ski run: a shallow trench with two pairs of tracks in it and banks of snow either side */
function trackCut(x: number, z: number) {
  const u = x - trackX(z);
  const g = (c: number, w: number) => Math.exp(-(((u - c) / w) ** 2));
  const lines = g(-0.045, 0.006) + g(-0.015, 0.006) + g(0.02, 0.006) + g(0.05, 0.006);
  const run = -0.012 * g(0, 0.06) - 0.006 * lines + 0.016 * (g(-0.1, 0.025) + g(0.1, 0.025));
  return run * smooth(-0.85, -0.6, z) * smooth(0.78, 0.6, z);
}
function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * A fir made the way miniature trees are made for dioramas and real snow globes: a "bottle
 * brush" of fibrous needle sprays twisted round a wire trunk, tier on tier, drooping a little,
 * the sisal fibre uneven in colour, and fluffy white flocking lumped on the top of the branches.
 * Its outline follows the same cone as before, so ornaments and lights still sit on its surface.
 */
function firGeometry(h: number, r: number, tiers: number, snow: number, seed: number, dark: THREE.Color, light: THREE.Color) {
  const parts: THREE.BufferGeometry[] = [];
  const white = new THREE.Color('#f4f6fa'), flockShade = new THREE.Color('#dfe5ee');
  const c = new THREE.Color();
  const colour = (g: THREE.BufferGeometry, fn: (i: number, y: number, ny: number) => THREE.Color) => {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const k = fn(v, pos.getY(v), nrm.getY(v));
      col.set([k.r, k.g, k.b], v * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  };
  // the cone the branches fill: wide at the bottom, to a point at the top
  const envelope = (y: number) => {
    const k = (y - h * 0.12) / (h * 0.7);
    return Math.max(0.012 * h, r * (1 - 0.78 * Math.min(1.25, Math.max(0, k))) * 0.98);
  };
  const layers = 14 + tiers * 2;
  let n = 0;
  for (let L = 0; L < layers; L++) {
    const y = h * (0.1 + 0.82 * (L / (layers - 1)));
    const len = envelope(y);
    const sprays = Math.max(5, Math.round(5 + 7 * (len / r)));
    for (let j = 0; j < sprays; j++) {
      n++;
      const a = (j / sprays) * Math.PI * 2 + L * 0.9 + hash(seed + n) * 0.6;
      const ll = len * (0.82 + 0.3 * hash(seed + n * 1.7));
      const w = Math.max(0.006, ll * 0.2) * (0.85 + 0.3 * hash(seed + n * 2.3));
      // a spray of needles: a flattened, ragged cone pointing out from the trunk
      const g = new THREE.ConeGeometry(w, ll, 5, 1, true);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const x = pos.getX(v), yy = pos.getY(v), z = pos.getZ(v);
        const f = 1 + 0.45 * (hash(seed + n * 13 + v * 0.77) - 0.5); // fibre, not a smooth cone
        pos.setXYZ(v, x * f, yy, z * f * 0.55);
      }
      g.translate(0, ll / 2, 0);
      g.rotateZ(-(Math.PI / 2 - 0.22 - 0.15 * hash(seed + n * 3.1))); // out, drooping a little
      g.rotateY(a);
      g.translate(0, y, 0);
      g.computeVertexNormals();
      const base = dark.clone().lerp(light, 0.15 + 0.6 * hash(seed + n * 5.3));
      colour(g, (v, vy, ny) => {
        c.copy(base).multiplyScalar(0.8 + 0.35 * hash(seed + n * 7 + v * 1.3));
        // flocking settles on the upper side of the branch, more toward its tip and the top of the tree
        const up = smoothStep(0.05, 0.6, ny + 0.35 * (hash(seed + n * 11 + v) - 0.5));
        return c.lerp(white, snow * up * (0.65 + 0.35 * (vy / h)));
      });
      parts.push(g);
      // lumps of flock sitting on the branch
      if (hash(seed + n * 17) < snow * 0.85) {
        const lump = new THREE.IcosahedronGeometry(1, 0);
        const lp = lump.attributes.position as THREE.BufferAttribute;
        for (let v = 0; v < lp.count; v++) {
          const f = 0.8 + 0.4 * hash(seed + n * 19 + v);
          lp.setXYZ(v, lp.getX(v) * f, lp.getY(v) * f, lp.getZ(v) * f);
        }
        const t = 0.45 + 0.35 * hash(seed + n * 23);
        lump.scale(ll * 0.32, w * 0.55, w * 0.9);
        lump.translate(ll * t, w * 0.25 - ll * t * 0.25, 0);
        lump.rotateY(a);
        lump.translate(0, y, 0);
        lump.computeVertexNormals();
        colour(lump, (v) => c.copy(white).lerp(flockShade, hash(seed + v * 3.7 + n)));
        parts.push(lump);
      }
    }
  }
  // the wire trunk, wrapped in fibre, and a tuft at the very top
  const trunk = new THREE.CylinderGeometry(r * 0.025, r * 0.06, h * 0.98, 6);
  trunk.translate(0, h * 0.49, 0);
  colour(trunk, () => c.set('#4a3226'));
  parts.push(trunk);
  const tip = new THREE.ConeGeometry(h * 0.03, h * 0.12, 6);
  tip.translate(0, h * 0.94, 0);
  colour(tip, (v) => c.copy(dark).lerp(white, snow * (v % 3 === 0 ? 0.8 : 0.2)));
  parts.push(tip);
  const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  parts.forEach((p) => p.dispose());
  geo.computeVertexNormals();
  return geo;
}
function smoothStep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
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
attribute float aGold;
uniform float uPx;
uniform float uTime;
uniform float uGlitter;
uniform float uFloor;
varying float vGlint;
varying float vAlpha;
varying float vGold;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // drawn as if at the very back: the hill, trees, Christmas tree and skiers always stand in front
  // of the glitter, so it only ever shows in the open water above the mountains, never over the scene
  gl_Position.z = gl_Position.w * 0.99999;
  // gold glitter: flat flakes flashing as they tumble (faster, sharper glints), only once shaken
  float g = aGold * uGlitter;
  gl_PointSize = max(1.3, aSize * uPx / max(-mv.z, 0.1) * mix(1.0, 1.25, aGold));
  float sp = mix(0.35 + aGlint * 0.9, 3.0 + aGlint * 7.0, aGold); // silver twinkles slowly, gold flashes as it tumbles
  // each speck of glitter is a tiny flat flake: it flashes when it turns to face the light
  vGlint = pow(max(sin(uTime * sp + aGlint * 60.0), 0.0), mix(14.0, 8.0, aGold));
  vGold = g;
  // phones: only the open water above the mountains shows glitter (their depth buffers are too
  // coarse to hide it reliably behind the skiers and trees, so it is faded out down there instead)
  vAlpha = smoothstep(uFloor, uFloor + 0.14, position.y);
}`;
const SNOW_FRAG = /* glsl */ `
uniform float uW;
varying float vGlint;
varying float vAlpha;
varying float vGold;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.2, d);
  // fine silver glitter dust: mostly a soft pale speck, flashing bright when it catches the light
  vec3 snow = vec3(0.86, 0.88, 0.92) * (0.6 + 1.9 * vGlint);
  a *= 0.55 + 0.45 * vGlint;
  vec3 gold = mix(vec3(0.95, 0.66, 0.16), vec3(1.0, 0.92, 0.62), vGlint) * (1.05 + 1.6 * vGlint);
  gl_FragColor = vec4(mix(snow, gold, vGold), a * 0.9 * uW * vAlpha);
}`;

/** the magic burst: gold sparkles, added on top so they glow */
const BURST_VERT = /* glsl */ `
attribute float aA;
attribute float aSize;
attribute float aSeed;
uniform float uPx;
uniform float uTime;
uniform float uFloor;
varying float vA;
varying float vTw;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // behind the scene, like the glitter: the sparks show in the open water, never over the trees,
  // the Christmas tree or the skiers
  gl_Position.z = gl_Position.w * 0.99999;
  gl_PointSize = max(1.5, aSize * uPx / max(-mv.z, 0.1));
  vA = aA * smoothstep(uFloor, uFloor + 0.14, position.y);
  vTw = pow(0.5 + 0.5 * sin(uTime * (4.0 + aSeed * 6.0) + aSeed * 40.0), 3.0);
}`;
const BURST_FRAG = /* glsl */ `
uniform float uW;
varying float vA;
varying float vTw;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  // a soft round glow with a bright little star in it
  float core = smoothstep(0.5, 0.0, d);
  float star = max(0.0, 1.0 - abs(c.x) * 12.0) * smoothstep(0.5, 0.0, abs(c.y)) + max(0.0, 1.0 - abs(c.y) * 12.0) * smoothstep(0.5, 0.0, abs(c.x));
  vec3 gold = mix(vec3(1.0, 0.68, 0.2), vec3(1.0, 0.95, 0.75), vTw);
  float a = (core * core * (0.6 + 0.8 * vTw) + star * 0.5 * vTw) * vA * uW;
  gl_FragColor = vec4(gold * a, a);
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
  vec3 mount = mix(vec3(0.22, 0.3, 0.44), vec3(0.78, 0.83, 0.92), snowline);
  mount = mix(mount, sky, 0.18);                                        // the haze of distance
  // above the mountains there is no painted sky: only clear water, so the room behind the globe
  // shows through the glass (refracted), as in a real snow globe. The mountains stand as a
  // painted backdrop panel along the back.
  if (m < 0.5 && y > -0.05) discard;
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
  private deer!: THREE.Group;
  private time = 0;
  private grainT = { value: 0 };
  private shakeE = 0;
  private glitter = 0;
  // the magic burst when the globe is touched
  private BN: number;
  private bp: Float32Array;
  private bv: Float32Array;
  private bAge: Float32Array;
  private bLife: Float32Array;
  private bA: Float32Array;
  private bSize: Float32Array;
  private bBase: Float32Array;
  private bNext = 0;
  private bLast = -9;
  private burstGeo: THREE.BufferGeometry;
  private burstMat: THREE.ShaderMaterial;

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
          // one tall window up and to the left, as a big softbox: a soft-edged rectangle, brighter at the
          // top, fading toward the sill. On the curved glass it becomes the smooth, stretched highlight
          // a real globe shows, never a dot
          vec3 wc = normalize(vec3(-0.55, 0.5, 0.67));
          vec3 wu = normalize(cross(vec3(0.0, 1.0, 0.0), wc));
          vec3 wv = cross(wc, wu);
          float wf = dot(d, wc);
          vec2 q = vec2(dot(d, wu), dot(d, wv)) / max(wf, 0.2);
          float win = smoothstep(0.27, 0.17, abs(q.x)) * smoothstep(0.6, 0.44, abs(q.y)) * step(0.0, wf);
          // thin glazing bars: one upright, one across, softened by the blur like a real reflection
          win *= 1.0 - 0.85 * smoothstep(0.03, 0.012, abs(q.x)) - 0.85 * smoothstep(0.03, 0.012, abs(q.y - 0.08));
          win = max(win, 0.0);
          c += vec3(1.0, 0.99, 0.97) * win * mix(4.0, 7.0, smoothstep(-0.5, 0.5, q.y)); // daylight: far brighter than the room
          // the room's pale wall around it, a broad faint bounce
          c += vec3(0.5, 0.53, 0.6) * 0.18 * smoothstep(0.2, 0.9, dot(d, wc));
          // a dark room otherwise, so the glass stays clear and only its rim and highlights show
          c += vec3(1.0, 0.55, 0.25) * 0.5 * smoothstep(0.6, 0.95, dot(d, normalize(vec3(0.8, -0.1, -0.5))));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const roomBall = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), roomMat);
    room.add(roomBall);
    this.env = pm.fromScene(room, 0.02).texture;
    roomBall.geometry.dispose();
    roomMat.dispose();
    pm.dispose();

    // film grain over every lit surface, changing each stop-motion frame
    const grainT = this.grainT;
    // sparkle = granular, glittery snow like the fine fake snow in a real globe: a sandy grain
    // fixed to the surface, and a scatter of specks that flash on and off from frame to frame
    const std = <T extends THREE.Material>(m: T, sparkle = false) => {
      this.std.push(m);
      if (sparkle) (m as unknown as { defines: Record<string, string> }).defines = { SPARKLE: '' };
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uGrainT = grainT;
        sh.vertexShader = 'varying vec3 vSp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSp = transformed;');
        sh.fragmentShader = 'uniform float uGrainT;\nvarying vec3 vSp;\n' + sh.fragmentShader.replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
  #ifdef SPARKLE
  {
    float g1 = fract(sin(dot(floor(vSp * 340.0), vec3(39.3, 11.7, 83.1))) * 24634.6);
    gl_FragColor.rgb *= 0.88 + 0.16 * g1;
    float h = fract(sin(dot(floor(vSp * 230.0), vec3(12.99, 78.23, 37.71))) * 43758.5);
    float on = smoothstep(0.55, 1.0, sin(uGrainT * (0.6 + h * 0.8) + h * 60.0)); // a slow, soft twinkle
    gl_FragColor.rgb += vec3(0.95, 0.96, 1.0) * step(0.972, h) * on * 0.55;
  }
  #endif
  { vec2 q = floor(gl_FragCoord.xy * 0.75); float gr = fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); gl_FragColor.rgb *= 0.985 + 0.03 * gr; }`,
        );
      };
      return m;
    };

    // ---- lights (they reach only the globe's standard materials)
    // soft daylight, like a miniature shot by a window: a cool sky fill and a low warm-white key
    g.add(new THREE.HemisphereLight(new THREE.Color('#b9cbec'), new THREE.Color('#e9ecf2'), 0.95));
    const key = new THREE.DirectionalLight(new THREE.Color('#fff6ea'), 1.3);
    key.position.set(-0.9, 1.0, 0.7);
    g.add(key);
    const warm = new THREE.PointLight(new THREE.Color('#ffb36b'), 0.18, 0.7, 1.6);
    warm.position.set(0.14, 0.1, 0.3);
    g.add(warm);

    // ---- the sky behind, on the inside back of the globe
    this.domeMat = new THREE.ShaderMaterial({ vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, transparent: true, uniforms: { uW: { value: 0 }, uTime: { value: 0 } } });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R_IN, 64, 32), this.domeMat);
    dome.renderOrder = 1;
    g.add(dome);

    // ---- the snowy ground: a slope with a ski track, filling the bottom of the globe
    const snowMat = std(new THREE.MeshStandardMaterial({ color: new THREE.Color('#eef2f8'), roughness: 0.92, metalness: 0, envMap: this.env, envMapIntensity: 0.35 }), true);
    const groundMat = std(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, envMap: this.env, envMapIntensity: 0.35 }), true);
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
    {
      const col = new Float32Array(gp.count * 3);
      const top = new THREE.Color('#f6f8fc'), shade = new THREE.Color('#bfcadb'), c = new THREE.Color();
      for (let i = 0; i < gp.count; i++) {
        const x = gp.getX(i), z = gp.getZ(i);
        const cut = trackCut(x, z);
        c.copy(top).lerp(shade, Math.min(1, Math.max(0, -cut * 70)) * 0.8);
        c.multiplyScalar(0.96 + 0.05 * hash(i * 0.731)); // cotton isn't even
        col.set([c.r, c.g, c.b], i * 3);
      }
      ground.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    g.add(new THREE.Mesh(ground, groundMat));
    // the snow below the surface, so the bottom of the globe is full
    const below = new THREE.SphereGeometry(R_IN * 0.995, 64, 24, 0, Math.PI * 2, Math.PI * 0.64, Math.PI * 0.36);
    g.add(new THREE.Mesh(below, snowMat));

    // ---- snowy firs around the edge (sized so they stay inside the glass)
    const firMat = std(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMap: this.env, envMapIntensity: 0.25, flatShading: true }), true);
    const dark = new THREE.Color('#14301f'), light = new THREE.Color('#2e5a3a');
    const firs: [number, number, number, number][] = [
      [-0.55, -0.35, 0.42, 0.15], [-0.66, -0.18, 0.4, 0.15], [0.05, -0.7, 0.36, 0.13], [0.35, -0.55, 0.46, 0.15],
      [0.62, -0.18, 0.4, 0.14], [-0.72, 0.05, 0.3, 0.11], [0.6, 0.3, 0.26, 0.1], [-0.55, 0.45, 0.22, 0.09],
    ];
    firs.forEach(([x, z, h, r], i) => {
      const y = groundY(x, z) - 0.01;
      const top = Math.sqrt(Math.max(R_IN * R_IN - x * x - z * z, 0)) - 0.04;
      const hh = Math.min(h, top - y);
      if (hh < 0.08) return;
      const geo = firGeometry(hh, r * (hh / h), 6, 0.5, i * 7.3, dark, light); // snow on the tips only, so the tree's form reads
      const m = new THREE.Mesh(geo, firMat);
      m.position.set(x, y, z);
      m.rotation.y = hash(i + 4) * 6.28;
      g.add(m);
    });

    // ---- the Christmas tree, in the middle
    const tx = 0.14, tz = 0.12, ty = groundY(tx, tz) - 0.01, th = 0.6;

    // ---- cotton-wool snow: lumpy clumps heaped in a drift against the front of the tree (as the
    // reference heaps snow over its packet), along the banks of the run and at the foot of the firs
    {
      // indexed, so the normals are shared and the lumps shade softly, not as flat facets
      const clumpGeo = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute('normal').deleteAttribute('uv'));
      const cp = clumpGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < cp.count; i++) {
        const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
        const k = 1 + 0.18 * Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 - y * 2.9) + 0.08 * Math.sin(x * 11 + z * 13);
        cp.setXYZ(i, x * k, y * k, z * k);
      }
      clumpGeo.computeVertexNormals();
      const spots: [number, number, number][] = []; // x, z, size
      for (let i = 0; i < 70; i++) {
        // the drift: an arc in front of the tree, highest in the middle
        const a = (hash(i * 1.3) - 0.5) * 2.4, rr = 0.2 + 0.08 * hash(i * 2.9);
        spots.push([tx + Math.sin(a) * rr, tz + Math.cos(a) * rr * 0.8, 0.03 + 0.035 * hash(i * 4.1) * (1 - Math.abs(a) / 1.6)]);
      }
      for (let i = 0; i < 90; i++) {
        // the banks of the run
        const z = -0.6 + 1.3 * hash(i * 5.7), side = i % 2 ? 1 : -1;
        spots.push([trackX(z) + side * (0.1 + 0.02 * hash(i * 6.1)), z, 0.012 + 0.014 * hash(i * 7.3)]);
      }
      firs.forEach(([x, z, , r], j) => {
        for (let i = 0; i < 6; i++) {
          const a = hash(j * 9 + i) * 6.28;
          spots.push([x + Math.cos(a) * r * 0.9, z + Math.sin(a) * r * 0.9, 0.02 + 0.02 * hash(j + i * 3.3)]);
        }
      });
      const ok = spots.filter(([x, z, s]) => Math.hypot(x, z) + s < 0.86);
      const clumps = new THREE.InstancedMesh(clumpGeo, snowMat, ok.length);
      const Mc = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      ok.forEach(([x, z, sz], i) => {
        e.set(hash(i * 3.3) * 6.28, hash(i * 8.8) * 6.28, 0);
        Mc.compose(new THREE.Vector3(x, groundY(x, z) + sz * 0.15, z), q.setFromEuler(e), new THREE.Vector3(sz, sz * 0.6, sz));
        clumps.setMatrixAt(i, Mc);
      });
      g.add(clumps);
    }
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

    // ---- skiers: little figurines, like model-railway people: boots on skis, knees bent, a
    // jacket leaning into the run, arms out holding poles, a face, a hat and goggles
    {
      const mat = (c: string, rough = 0.6) => std(new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: rough }));
      const limbGeo = new THREE.CylinderGeometry(1, 0.85, 1, 8); // unit limb, stretched into place
      const up = new THREE.Vector3(0, 1, 0);
      const limb = (grp: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
        const d = b.clone().sub(a);
        const mesh = new THREE.Mesh(limbGeo, m);
        mesh.position.copy(a).addScaledVector(d, 0.5);
        mesh.quaternion.setFromUnitVectors(up, d.clone().normalize());
        mesh.scale.set(r, d.length(), r);
        grp.add(mesh);
      };
      const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      const ball = new THREE.SphereGeometry(1, 12, 9);
      const cap = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      const box = new THREE.BoxGeometry(1, 1, 1);
      const put = (grp: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, p: THREE.Vector3, sc: THREE.Vector3, rx = 0) => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.copy(p);
        mesh.scale.copy(sc);
        mesh.rotation.x = rx;
        grp.add(mesh);
        return mesh;
      };
      // [jacket, trousers, hat]: classic painted-figurine colours, every jacket in a clear colour and
      // dark trousers, so each little skier reads against the white snow (white suits vanished)
      const outfits: [string, string, string][] = [
        ['#c8202f', '#1d2433', '#f2efe8'], ['#1f56c9', '#20242c', '#d8322b'], ['#e0a21b', '#2a2e38', '#1d2433'],
        ['#1d7a4a', '#1d2433', '#f2efe8'], ['#7a2f8f', '#20242c', '#e0a21b'], ['#d8551f', '#2a2e38', '#1f56c9'], ['#0f6f8c', '#1d2433', '#c8202f'],
      ];
      const skins = ['#e8c4a8', '#c99a76', '#8d5a3c', '#f0d2bc', '#b07a56', '#e2b796', '#6e4630'];
      const dark = mat('#1c1f26', 0.45), skiM = mat('#2b2f3a', 0.4), gog = mat('#d08a2a', 0.2), poleM = mat('#3a3d45', 0.35);
      outfits.forEach(([jc, pc, hc], i) => {
        const sk = new THREE.Group();
        const jm = mat(jc), pm = mat(pc, 0.7), hm = mat(hc, 0.75), skin = mat(skins[i], 0.55);
        for (const sx of [-1, 1]) {
          const x = sx * 0.0042;
          put(sk, box, skiM, V(x, 0.0007, 0.002), V(0.0034, 0.0012, 0.052));
          put(sk, box, dark, V(x, 0.0038, 0), V(0.0046, 0.0055, 0.0075));
          const ankle = V(x, 0.006, 0.0005), knee = V(x * 1.05, 0.0165, 0.0055), hip = V(x * 0.8, 0.0265, -0.0005);
          limb(sk, ankle, knee, 0.0021, pm);
          limb(sk, knee, hip, 0.0026, pm);
          // arms out, holding the poles
          const sh = V(sx * 0.0052, 0.0375, 0.0025), el = V(sx * 0.0072, 0.0305, 0.0065), hand = V(sx * 0.0078, 0.0262, 0.0105);
          limb(sk, sh, el, 0.0017, jm);
          limb(sk, el, hand, 0.0015, jm);
          put(sk, ball, dark, hand, V(0.0017, 0.0017, 0.0017));
          limb(sk, hand.clone().add(V(0, 0.003, 0.0006)), V(sx * 0.0105, 0.0, -0.007), 0.00045, poleM);
        }
        // jacket: a rounded torso leaning into the run
        put(sk, ball, jm, V(0, 0.0325, 0.0015), V(0.0058, 0.0085, 0.0048), 0.35);
        put(sk, ball, pm, V(0, 0.0262, -0.0004), V(0.0052, 0.0035, 0.0042));
        // head, hat, goggles
        put(sk, ball, skin, V(0, 0.0445, 0.0045), V(0.0033, 0.0036, 0.0033));
        put(sk, cap, hm, V(0, 0.0452, 0.0042), V(0.0037, 0.0036, 0.0037), -0.25);
        put(sk, box, gog, V(0, 0.0447, 0.0075), V(0.0052, 0.0014, 0.0012));
        sk.userData.phase = i / outfits.length + 0.05 * hash(i * 2.2);
        sk.userData.lane = (i % 2 ? 1 : -1) * 0.03;
        sk.userData.speed = 1 / (20 + 6 * hash(i * 3.7));
        this.skiers.push(sk);
        g.add(sk);
      });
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
    const dx = -0.04, dz = 0.5; // by the foot of the run, as in the reference
    deer.position.set(dx, groundY(dx, dz) - 0.003, dz);
    deer.rotation.y = 2.4;
    deer.scale.setScalar(1.1);
    deer.userData.head = headD;
    this.deer = deer;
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
      color: 0xffffff, metalness: 0, roughness: 0, transmission: 1, thickness: 0.35, ior: 1.5,
      envMap: this.env, envMapIntensity: 1.0, specularIntensity: 1, transparent: true,
    }));
    // reflections only from the room (the window), never from the scene's lamps: a lamp on perfectly
    // smooth glass is a tiny overbright pinpoint that glows into a halo, the tell-tale CG look
    const glassStd = glass.onBeforeCompile;
    glass.onBeforeCompile = (sh, r) => {
      glassStd.call(glass, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular = vec3(0.0);');
    };
    glass.depthWrite = false; // so the snow inside is not hidden behind the glass's front face
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), glass);
    shell.renderOrder = 5;
    g.add(shell);

    // ---- snow: flakes that fall, settle, and swirl up when the globe is shaken
    this.N = compact ? 1600 : 6000; // fine glitter: many tiny specks (fewer on a phone's small globe)
    this.p = new Float32Array(this.N * 3);
    this.v = new Float32Array(this.N * 3);
    this.rest = new Uint8Array(this.N);
    const size = new Float32Array(this.N), glint = new Float32Array(this.N), gold = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) {
      this.spawn(i, true);
      size[i] = 0.004 + 0.007 * Math.pow(hash(i * 1.7), 2);
      glint[i] = hash(i * 9.1);
      gold[i] = hash(i * 3.31) < 0.45 ? 1 : 0;
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    this.snowGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.snowGeo.setAttribute('aGlint', new THREE.BufferAttribute(glint, 1));
    this.snowGeo.setAttribute('aGold', new THREE.BufferAttribute(gold, 1));
    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT, fragmentShader: SNOW_FRAG, transparent: true, depthWrite: false,
      uniforms: { uW: { value: 0 }, uGlitter: { value: 0 }, uFloor: { value: compact ? 0.3 : -10 }, uPx: { value: renderer.getPixelRatio() * renderer.domElement.height * 0.9 }, uTime: { value: 0 } },
    });
    const flakes = new THREE.Points(this.snowGeo, this.snowMat);
    flakes.frustumCulled = false;
    flakes.renderOrder = 6;
    g.add(flakes);

    // ---- the magic burst: a pool of gold sparkles, sent out from wherever the globe is touched
    this.BN = compact ? 260 : 420;
    this.bp = new Float32Array(this.BN * 3);
    this.bv = new Float32Array(this.BN * 3);
    this.bAge = new Float32Array(this.BN).fill(99);
    this.bLife = new Float32Array(this.BN).fill(1);
    this.bA = new Float32Array(this.BN);
    this.bSize = new Float32Array(this.BN);
    this.bBase = new Float32Array(this.BN);
    const seed = new Float32Array(this.BN);
    for (let i = 0; i < this.BN; i++) seed[i] = hash(i * 5.3);
    this.burstGeo = new THREE.BufferGeometry();
    this.burstGeo.setAttribute('position', new THREE.BufferAttribute(this.bp, 3));
    this.burstGeo.setAttribute('aA', new THREE.BufferAttribute(this.bA, 1));
    this.burstGeo.setAttribute('aSize', new THREE.BufferAttribute(this.bSize, 1));
    this.burstGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.burstMat = new THREE.ShaderMaterial({
      vertexShader: BURST_VERT, fragmentShader: BURST_FRAG, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uW: { value: 0 }, uFloor: { value: compact ? 0.3 : -10 }, uPx: { value: renderer.getPixelRatio() * renderer.domElement.height * 0.9 }, uTime: { value: 0 } },
    });
    const sparks = new THREE.Points(this.burstGeo, this.burstMat);
    sparks.frustumCulled = false;
    sparks.renderOrder = 7;
    g.add(sparks);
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

  /**
   * Magic: a soft burst of gold glitter from where the globe was touched (dir = the touch point
   * on the ball, object space). It blooms outward, slows, twinkles, then drifts down and fades.
   */
  burst(dir: THREE.Vector3) {
    if (this.time - this.bLast < 0.35) return;
    this.bLast = this.time;
    const o = dir.clone().normalize().multiplyScalar(0.7);
    const n = Math.floor(this.BN * 0.4);
    for (let k = 0; k < n; k++) {
      const i = this.bNext;
      this.bNext = (this.bNext + 1) % this.BN;
      // a random direction, leaning inward from the glass, at a gentle speed
      let x = 0, y = 0, z = 0, l = 2;
      while (l > 1 || l < 0.01) {
        x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1;
        l = x * x + y * y + z * z;
      }
      l = Math.sqrt(l);
      const sp = 0.25 + Math.random() * 0.6;
      this.bp.set([o.x, o.y, o.z], i * 3);
      this.bv.set([(x / l - o.x * 0.6) * sp, (y / l - o.y * 0.6) * sp + 0.12, (z / l - o.z * 0.6) * sp], i * 3);
      this.bAge[i] = 0;
      this.bLife[i] = 2.2 + Math.random() * 1.6;
      // a few big soft glows at the heart of the burst, the rest fine sparkles
      this.bBase[i] = k < 10 ? 0.06 + 0.04 * Math.random() : 0.012 + 0.02 * Math.random() * Math.random();
      if (k < 10) {
        this.bv[i * 3] *= 0.15; this.bv[i * 3 + 1] *= 0.15; this.bv[i * 3 + 2] *= 0.15;
        this.bLife[i] = 0.9;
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
    // smooth motion every frame; the grain and the sparkles in the snow change slowly
    this.time += dt;
    this.grainT.value = this.time % 1000;
    this.snowMat.uniforms.uTime.value = this.time;
    const tq = Math.floor(this.time * 12) / 12; // stop-motion time for the figurines
    this.domeMat.uniforms.uTime.value = this.time;
    const p = this.p, v = this.v;
    const sp = Math.min(3, spin.length());
    this.shakeE += Math.max(0, sp - 0.4) * dt * 1.5; // a real turn of the globe, not its idle drift
    const lift = Math.min(1, this.shakeE);
    // the gold glitter: only while the globe is being shaken; gone a second after it stops
    this.glitter = Math.max(lift, this.glitter * Math.exp(-dt / 0.45));
    this.snowMat.uniforms.uGlitter.value = smooth(0.25, 0.7, this.glitter);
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
      v[o + 1] += (sy * 1.6 - 0.028 + 0.02 * Math.sin(this.time * 0.5 + i * 0.7)) * dt; // fine glitter hangs in the water, sinking very slowly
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
    const want = Math.floor((calm ? 6 : 10) * dt * 60 * 0.3 * (this.N / 1600) + Math.random());
    for (let n = 0; n < want && resting > this.N * 0.3; n++) {
      const i = Math.floor(Math.random() * this.N);
      if (this.rest[i]) this.spawn(i, false);
    }
    (this.snowGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // the magic burst: smooth, every frame
    this.burstMat.uniforms.uTime.value = this.time;
    for (let i = 0; i < this.BN; i++) {
      const age = (this.bAge[i] += dt);
      const life = this.bLife[i];
      if (age > life) {
        this.bA[i] = 0;
        continue;
      }
      const o = i * 3, drag = Math.exp(-dt * 2.6);
      this.bv[o] *= drag; this.bv[o + 1] = this.bv[o + 1] * drag - 0.05 * dt; this.bv[o + 2] *= drag;
      // a lazy swirl, as if the water carried it round
      const sx = -this.bp[o + 2] * 0.25, sz = this.bp[o] * 0.25;
      let x = this.bp[o] + (this.bv[o] + sx) * dt, y = this.bp[o + 1] + this.bv[o + 1] * dt, z = this.bp[o + 2] + (this.bv[o + 2] + sz) * dt;
      const r = Math.hypot(x, y, z);
      if (r > 0.85) { x *= 0.85 / r; y *= 0.85 / r; z *= 0.85 / r; }
      this.bp[o] = x; this.bp[o + 1] = y; this.bp[o + 2] = z;
      const t = age / life;
      this.bA[i] = smooth(0, 0.06, age) * (1 - smooth(0.45, 1, t));
      this.bSize[i] = this.bBase[i] * (1 + 0.6 * (1 - smooth(0, 0.3, t)));
    }
    (this.burstGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.burstGeo.attributes.aA as THREE.BufferAttribute).needsUpdate = true;
    (this.burstGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;

    // the deer now and then lowers its head, a frame or two at a time
    const head = this.deer.userData.head as THREE.Mesh;
    const nod = Math.sin(tq * 0.35) > 0.6 ? 1 : 0;
    head.position.y = 0.1 - 0.025 * nod * Math.min(1, (Math.sin(tq * 0.35) - 0.6) * 8);
    // fairy lights twinkle softly
    const c = new THREE.Color();
    for (let i = 0; i < this.lights.count; i++) {
      const tw = 0.65 + 0.35 * Math.sin(this.time * (0.6 + hash(i) * 1.4) + i * 2.1);
      this.lights.setColorAt(i, c.copy(this.lightBase[i]).multiplyScalar(tw));
    }
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;

    // skiers glide down the track, one after another, and start again at the top
    // the figurines move like stop-motion puppets: posed afresh 12 times a second (no jitter);
    // the water, the glitter and the globe itself stay smooth
    this.skiers.forEach((sk) => {
      const ph = (tq * sk.userData.speed + sk.userData.phase) % 1;
      const z = -0.62 + ph * 1.25;
      const x = trackX(z) + sk.userData.lane;
      sk.position.set(x, groundY(x, z) + 0.004, z);
      const dz = 0.01, dxp = trackX(z + dz) - trackX(z);
      sk.rotation.y = Math.atan2(dxp, dz);
      const vis = smooth(0, 0.06, ph) * smooth(1, 0.92, ph);
      sk.scale.setScalar(Math.max(0.001, vis) * 1.85);
    });
  }

  private fading = true;
  setWeight(w: number, dt = 0.016) {
    super.setWeight(w, dt);
    this.snowMat.uniforms.uW.value = w;
    this.burstMat.uniforms.uW.value = w;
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
    // once it is less than half there it stops writing depth, so the scene fading in is never
    // cut off by an almost invisible snow floor (its own overlaps are hidden by then)
    const depth = w > 0.5;
    if (depth !== this.depthOn) {
      this.depthOn = depth;
      // only the parts that write depth by design (never the glass, which must stay see-through)
      if (!this.depthBase) this.depthBase = [...this.std, this.domeMat].filter((m) => m.depthWrite);
      this.depthBase.forEach((m) => (m.depthWrite = depth));
    }
  }
  private depthOn = true;
  private depthBase: THREE.Material[] | null = null;

  dispose() {
    super.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.std.forEach((m) => m.dispose());
    this.snowMat.dispose();
    this.burstMat.dispose();
    this.domeMat.dispose();
    this.env.dispose();
  }
}
