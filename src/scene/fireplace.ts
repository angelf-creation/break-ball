import * as THREE from 'three';
import { Creature } from './creature';
import { NOISE } from './shaders/chunks';

/**
 * Campfire: the campfire film (a lake at dusk, a fire of split logs) seen inside a glass ball,
 * turned to winter: snow painted over the mountains and the ground, and snow falling in front,
 * like a crystal ball. The film is played as it is, not redrawn:
 *  - a disc inside the ball, always turned to the viewer and upright, shows the video
 *    (public/video/campfire.mp4: a 10 s seamless loop, 720 px square, muted)
 *  - looked at through solid glass, the middle is gently magnified and the picture bends a little
 *    toward the rim, which darkens like thick glass does
 *  - the front glass adds a soft window reflection and a Fresnel rim on top
 *
 * The video only loads the first time the Fireplace is chosen, plays while it is showing and
 * pauses when it isn't. Until its first frame is in, the ball shows dark glass.
 */

const SCREEN_VERT = /* glsl */ `
varying vec2 vQ;
void main(){
  vQ = position.xy / 0.985;   // -1..1 across the disc
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SCREEN_FRAG = /* glsl */ `
${NOISE}
uniform float uW, uReady, uGlow, uT;
uniform vec2 uShift;   // looking into the ball from a new angle: the scene slides a little
uniform sampler2D uVid;
varying vec2 vQ;
vec3 film(vec2 uv){
  // the video frame is sRGB: decode it here (the browser hands video frames over undecoded)
  vec3 e = texture2D(uVid, uv).rgb;
  return mix(e / 12.92, pow((e + 0.055) / 1.055, vec3(2.4)), step(0.04045, e));
}

// Winter: snow painted onto the film in its own uv space, so it moves and bends with the picture.
// Measured on the film (linear light): sky ~0.24, mountain slopes 0.04-0.11, ground and logs ~0.002.
// broad, sharp-crested peaks (0..1), and the small breaks along a ridgeline
float peaks(float x, float seed){
  float a = 1.0 - abs(snoise(vec2(x, seed)));
  float b = 1.0 - abs(snoise(vec2(x * 2.3, seed + 4.0)));
  return a * a * 0.72 + b * 0.28;
}
// one snow-capped range: ridgeline height h(x), lit from the dusk sky on the left
vec4 range(vec2 uv, float base, float amp, float sc, float seed){
  float x = uv.x * sc;
  float h = base + amp * (peaks(x, seed) - 0.5) + amp * 0.05 * snoise(vec2(x * 11.0, seed + 9.0));
  float dy = h - uv.y;                                       // depth below the ridgeline
  float inside = smoothstep(-0.0015, 0.0015, dy);
  // which way the face looks, from the broad slope only; its edge wanders as it runs down
  float xw = x + 0.06 * snoise(vec2(x * 6.0, dy * 40.0 + seed));
  float dh = peaks(xw + 0.02, seed) - peaks(xw - 0.02, seed);
  float face = smoothstep(-0.02, 0.02, dh);                  // rising to the right = facing the light
  vec3 col = mix(vec3(0.075, 0.09, 0.14), vec3(0.2, 0.22, 0.29), face);
  // bare rock in a few streaks down the fall line, more of it lower down
  float streak = snoise(vec2((uv.x + dy * sign(dh) * 0.7) * sc * 7.0, dy * 5.0 + seed));
  float rock = smoothstep(0.5, 0.9, streak + dy * 3.0) * smoothstep(0.01, 0.05, dy);
  col = mix(col, vec3(0.035, 0.04, 0.06), rock * 0.6);
  col *= 1.0 + 0.2 * exp(-dy * 120.0) * face;               // the crest catches the last light
  return vec4(col, inside);
}
vec3 winter(vec3 c, vec2 uv){
  float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float flame = smoothstep(0.03, 0.14, c.r - c.b);          // firelight is never snowed over
  float above = smoothstep(0.686, 0.692, uv.y);              // above the far shore of the lake
  if (above > 0.0) {
    // the film's own hills, furthest back, take a haze of snow (the tree in front a dusting)
    float slope = smoothstep(0.018, 0.034, L) * (1.0 - smoothstep(0.15, 0.21, L));
    c = mix(c, vec3(0.12, 0.14, 0.2) * (0.8 + 0.4 * smoothstep(0.8, 0.95, uv.y)), slope * above * 0.55);
    // two snow-capped ranges in front of them; the black trunk on the right stays in front
    float keep = smoothstep(0.003, 0.012, L) * above;
    vec4 far = range(uv, 0.79, 0.11, 2.2, 1.7);
    far.rgb = mix(far.rgb, vec3(0.16, 0.2, 0.3), 0.3);        // the haze of distance
    c = mix(c, far.rgb, far.a * keep);
    vec4 near = range(uv, 0.742, 0.07, 3.3, 8.3);
    // a band of dark, snow-flecked forest along the shore
    float forest = 1.0 - smoothstep(0.7, 0.722 + 0.01 * snoise(vec2(uv.x * 40.0, 2.0)), uv.y);
    float fleck = smoothstep(0.3, 0.8, snoise(uv * vec2(90.0, 60.0)));
    near.rgb = mix(near.rgb, mix(vec3(0.02, 0.026, 0.04), vec3(0.11, 0.12, 0.17), fleck * 0.6), forest);
    c = mix(c, near.rgb, near.a * keep);
  }
  // the ground: deep snow round the fire, out to the shore
  float ground = 1.0 - smoothstep(0.355, 0.395, uv.y + 0.012 * snoise(vec2(uv.x * 14.0, 0.0)));
  // the log pile is kept clear, its edge melted back irregularly
  float hw = 0.29 * max(0.0, 1.0 - uv.y / 0.47) * (1.0 + 0.22 * snoise(vec2(uv.y * 11.0, 3.0)));
  float edge = abs(uv.x - 0.515) - hw;
  float pile = (1.0 - smoothstep(-0.01, 0.03, edge)) * step(uv.y, 0.47);
  float g = ground * (1.0 - pile) * (1.0 - smoothstep(0.02, 0.06, L)) * (1.0 - flame);
  // soft drifts, lit from the dusk sky above, and the fire's warm light on the snow nearest it
  float drift = fbm(vec2(uv.x * 7.0, uv.y * 18.0));
  vec3 snow = vec3(0.075, 0.09, 0.135) * (0.82 + 0.35 * drift);
  snow *= mix(0.4, 1.0, smoothstep(0.0, 0.07, edge));       // wet, darker snow where it melts back
  vec2 fd = (uv - vec2(0.515, 0.13)) * vec2(1.0, 1.5);
  float fl = 0.9 + 0.1 * sin(uT * 7.0) * sin(uT * 3.1 + 1.0);
  snow += vec3(0.3, 0.11, 0.03) * exp(-dot(fd, fd) * 10.0) * fl * (1.0 + uGlow * 0.6);
  // a few crystals catch the light
  vec2 cell = floor(uv * 300.0);
  float tw = step(0.996, hash12(cell)) * (0.5 + 0.5 * sin(uT * 2.0 + hash12(cell + 5.0) * 40.0));
  snow += vec3(0.5, 0.48, 0.45) * tw * 0.3;
  c = mix(c, snow, g);
  // snow lodged on the dark bushes and branches along the shore
  float twig = (1.0 - smoothstep(0.012, 0.03, L)) * smoothstep(0.34, 0.4, uv.y) * (1.0 - above) * (1.0 - flame);
  float dust = smoothstep(0.45, 0.8, snoise(uv * vec2(38.0, 55.0))) * twig;
  c = mix(c, vec3(0.06, 0.07, 0.1), dust * 0.4);
  return c;
}

// snow falling in front of the scene: three depths of soft flakes, drifting as they fall
float flakes(vec2 q, float sc, float speed, float sz, float t){
  vec2 p = q * sc + vec2(0.0, t * speed);
  p.x += 0.35 * sin(p.y * 0.6 + t * 0.4 + sc);
  vec2 id = floor(p);
  vec2 o = hash22(id) - 0.5;
  float d = length(fract(p) - 0.5 - o * 0.6);
  return step(0.55, hash12(id + 11.0)) * (1.0 - smoothstep(sz * 0.35, sz, d));
}

void main(){
  float r = length(vQ);
  if (r > 1.0) discard;
  // through a solid glass ball: the middle is magnified a little, and toward the rim the picture
  // is pulled outward and squeezed, the way a lens bends it. Kept gentle.
  float bend = 0.8 + 0.14 * r * r + 0.06 * pow(r, 8.0);
  // the shift is strongest in the middle (seen through the most glass), none at the rim
  vec2 uv = 0.5 + 0.5 * vQ * bend + uShift * (1.0 - r * r);
  // a hint of dispersion right at the rim, as thick glass does (barely visible)
  float disp = 0.006 * pow(r, 6.0);
  vec3 c = vec3(film(uv + vQ * disp).r, film(uv).g, film(uv - vQ * disp).b);
  c = winter(c, uv);

  // calmer light: highlights rolled off softly (the flames glow instead of blazing), colour a
  // little quieter, the dusk blue kept gentle, and a soft warm glow around the fire
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(lum), c, 0.86);
  c = c / (1.0 + c * 0.55) * 1.2;
  c *= vec3(1.0, 0.97, 0.94);
  vec2 fireAt = vec2(0.02, -0.18);
  float warm = exp(-dot(vQ - fireAt, vQ - fireAt) * 2.6);
  c += vec3(0.09, 0.04, 0.012) * warm * (0.85 + 0.15 * sin(uGlow * 3.0));
  c *= 1.0 + uGlow * 0.3 * vec3(1.0, 0.75, 0.45);
  // a soft vignette: calm at the edges, light gathered in the middle
  c *= mix(1.0, 0.72, smoothstep(0.35, 1.0, r));

  // the falling snow, faintly warmed where it passes the fire
  float fall = flakes(vQ, 8.0, 0.55, 0.085, uT) * 0.5 + flakes(vQ, 13.0, 0.7, 0.08, uT) * 0.3 + flakes(vQ, 21.0, 0.8, 0.075, uT) * 0.16;
  vec3 flakeC = mix(vec3(0.55, 0.6, 0.72), vec3(0.9, 0.55, 0.3), warm * 0.8);
  c += flakeC * fall * uReady;
  // dark glass until the first frame is in, then the film fades up
  c = mix(vec3(0.02, 0.018, 0.022), c, uReady);
  gl_FragColor = vec4(c, uW);
}`;

/** the small flames a touch sets off: camera-facing points, each a little flickering tongue */
const LICK_VERT = /* glsl */ `
attribute float aLife;   // 1 at birth, 0 when gone
attribute float aSize;
attribute float aSeed;
attribute float aKind;   // 0 a small flame, 1 an ember
uniform float uPx;
varying float vLife;
varying float vSeed;
varying float vKind;
void main(){
  vLife = aLife;
  vSeed = aSeed;
  vKind = aKind;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // grows quickly, then shrinks as it burns out
  float s = aSize * smoothstep(0.0, 0.15, 1.0 - aLife + 0.02) * (0.35 + 0.65 * aLife);
  gl_PointSize = clamp(s * uPx * 2.4 / max(-mv.z, 0.1), 1.0, 160.0);
}`;
const LICK_FRAG = /* glsl */ `
${NOISE}
uniform float uW, uT;
varying float vLife;
varying float vSeed;
varying float vKind;
void main(){
  vec2 p = gl_PointCoord;
  float x = (p.x - 0.5) * 2.0;
  float y = 1.0 - p.y;                  // 0 at the bottom of the sprite
  if (vLife <= 0.0) discard;
  float t = uT * 1.6 + vSeed * 10.0;
  if (vKind > 0.5) {
    // an ember: a hot point with a small glow, flickering as it cools
    float d = length(vec2(x, y * 2.0 - 1.0));
    float fl = 0.7 + 0.3 * sin(t * 9.0 + vSeed * 30.0);
    float core = exp(-d * d * 18.0), glow = exp(-d * d * 4.0) * 0.25;
    vec3 ec = mix(vec3(1.0, 0.32, 0.05), vec3(1.0, 0.78, 0.45), vLife);
    gl_FragColor = vec4(ec * (core + glow) * fl * smoothstep(0.0, 0.3, vLife) * uW, 1.0);
    return;
  }
  float n = snoise(vec2(x * 2.2 + vSeed * 7.0, y * 3.0 - t * 1.8)) * 0.6 + snoise(vec2(x * 5.0 - vSeed, y * 6.0 - t * 3.0)) * 0.4;
  // a tongue: round at the root, tapering upward, swaying more toward the tip
  float sway = n * 0.3 * y * y + 0.05 * sin(t * 1.7) * y;
  // a slim tongue: rounded at the root, tapering to a flickering point, well inside the sprite
  float w = mix(0.3, 0.0, pow(clamp(y / 0.85, 0.0, 1.0), 0.65)) * (0.9 + 0.2 * n);
  float body = 1.0 - smoothstep(w * 0.25, w, abs(x - sway));
  body *= smoothstep(0.02, 0.1, y) * (1.0 - smoothstep(0.4, 0.85, y + n * 0.18));
  float T = clamp(body * (1.05 - y * 1.1) + n * 0.08, 0.0, 1.0) * (0.5 + 0.5 * vLife);
  vec3 c = mix(vec3(0.5, 0.06, 0.0), vec3(1.0, 0.36, 0.06), smoothstep(0.08, 0.45, T));
  c = mix(c, vec3(1.0, 0.7, 0.3), smoothstep(0.42, 0.75, T));
  c = mix(c, vec3(1.0, 0.9, 0.7), smoothstep(0.75, 1.0, T));
  float a = body * smoothstep(0.0, 0.3, T) * smoothstep(0.0, 0.25, vLife) * 0.8;
  // a soft warm halo round it, so it sits in the scene rather than on it
  float halo = exp(-dot(vec2(x, (y - 0.3) * 1.4), vec2(x, (y - 0.3) * 1.4)) * 3.0) * 0.12 * vLife;
  gl_FragColor = vec4((c * a * 0.9 + vec3(1.0, 0.45, 0.12) * halo) * uW, 1.0);
}`;

export const GLASS_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vWp;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWp = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/*
 * The glass, modelled on a crystal ball photographed in a studio:
 *  - it reflects the room: a large softbox up to the left (a broad, bright, crisp-edged window
 *    that curves with the ball), a dim strip light to the right, a light ceiling and a dark floor
 *  - reflection follows Fresnel for glass (n = 1.5): faint face-on, strong at the rim
 *  - thick glass at the rim carries less of the picture through, so the edge reads darker,
 *  - except low on the side away from the softbox, where light through the ball gathers into a
 *    bright crescent
 * Premultiplied: alpha is how much of the film the glass covers, colour is what it adds.
 */
export const GLASS_FRAG = /* glsl */ `
uniform float uW;
varying vec3 vN;
varying vec3 vWp;
float box(vec3 R, vec3 c, vec2 size, float soft){
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), c));
  vec3 v = cross(c, u);
  float f = dot(R, c);
  vec2 q = vec2(dot(R, u), dot(R, v)) / max(f, 0.15);
  vec2 d = abs(q) - size;
  float e = max(d.x, d.y);
  return (1.0 - smoothstep(-soft, soft, e)) * smoothstep(0.0, 0.2, f);
}
vec3 room(vec3 R){
  // ceiling light grey, floor dark, a soft horizon between
  vec3 c = mix(vec3(0.03), vec3(0.2, 0.2, 0.21), smoothstep(-0.25, 0.45, R.y));
  // the big softbox, up-left and in front: bright, even, its edges crisp but not hard
  c += vec3(1.0, 0.99, 0.97) * 1.9 * box(R, normalize(vec3(-0.8, 0.56, -0.08)), vec2(0.8, 0.5), 0.03);
  // a narrow strip light to the right
  c += vec3(0.85, 0.88, 0.95) * 0.55 * box(R, normalize(vec3(0.95, 0.05, 0.3)), vec2(0.08, 0.6), 0.05);
  return c;
}
void main(){
  vec3 V = normalize(cameraPosition - vWp);
  vec3 N = normalize(vN);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fr = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = room(R) * fr;
  // where the softbox shows, the reflection is strong even face-on (it is far brighter than the film)
  float key = box(R, normalize(vec3(-0.8, 0.56, -0.08)), vec2(0.8, 0.5), 0.03);
  refl += vec3(1.0, 0.99, 0.97) * key * 0.2 * (1.0 - fr);

  // the rim in screen terms: 0 at the centre, 1 at the silhouette, and which way it points
  vec3 Nv = normalize((viewMatrix * vec4(N, 0.0)).xyz);
  float rim = 1.0 - ndv;
  // light through the ball gathers low on the far side from the softbox: a bright crescent
  float side = clamp(dot(normalize(Nv.xy + 1e-4), normalize(vec2(0.62, -0.78))), 0.0, 1.0);
  float crescent = smoothstep(0.55, 0.85, rim) * (1.0 - smoothstep(0.93, 1.0, rim)) * pow(side, 2.5);
  vec3 add = refl + vec3(1.0, 0.98, 0.95) * crescent * 0.55;
  // thick glass at the rim lets less of the picture through (but never on the crescent)
  float cover = clamp(smoothstep(0.45, 0.98, rim) * 0.6 * (1.0 - crescent) + key * 0.3 + fr * 0.5, 0.0, 0.92);
  gl_FragColor = vec4(add * uW, cover * uW);
}`;

type Uniforms = Record<string, { value: unknown }>;

export class Fireplace extends Creature {
  private screen: THREE.Mesh;
  private video: HTMLVideoElement | null = null;
  private tex: THREE.VideoTexture | null = null;
  private vidU = { value: null as THREE.Texture | null };
  private readyU = { value: 0 };
  private glowU = { value: 0 };
  private hasFrame = false;
  private failed = false;
  private idle = 0;
  private gust = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  // looking in from a new angle: where the view has settled, and the slide it makes
  private shiftU = { value: new THREE.Vector2() };
  private viewBase: THREE.Vector3 | null = null;
  private shiftV = new THREE.Vector2();
  // small flames from touches (positions are in the film's own plane, 1 = the ball's radius)
  private licks: THREE.Points;
  private lk: { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; ember: boolean }[] = [];
  private lkPos: Float32Array;
  private lkLife: Float32Array;
  private lkSize: Float32Array;
  private lkKind: Float32Array;
  private invQ = new THREE.Quaternion();
  private target = new THREE.Vector2();
  private timeU = { value: 0 };
  private sinceLick = 0;

  constructor(U: Uniforms, renderer: THREE.WebGLRenderer, compact: boolean) {
    super(U);
    // a 1x1 dark pixel until the film is in
    const dark = new THREE.DataTexture(new Uint8Array([5, 4, 5, 255]), 1, 1);
    dark.needsUpdate = true;
    this.own(dark);
    this.vidU.value = dark;
    this.screen = this.add(new THREE.CircleGeometry(0.985, 96), SCREEN_VERT, SCREEN_FRAG, 2,
      { uVid: this.vidU, uReady: this.readyU, uGlow: this.glowU, uShift: this.shiftU, uT: this.timeU }, { side: THREE.FrontSide, depthWrite: false });
    // the small flames live on the film's plane, so they turn with it
    const N = compact ? 24 : 40;
    this.lkPos = new Float32Array(N * 3);
    this.lkLife = new Float32Array(N);
    this.lkSize = new Float32Array(N);
    this.lkKind = new Float32Array(N);
    const seeds = new Float32Array(N).map(() => Math.random());
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.lkPos, 3));
    lg.setAttribute('aLife', new THREE.BufferAttribute(this.lkLife, 1));
    lg.setAttribute('aSize', new THREE.BufferAttribute(this.lkSize, 1));
    lg.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    lg.setAttribute('aKind', new THREE.BufferAttribute(this.lkKind, 1));
    for (let i = 0; i < N; i++) this.lk.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 0.1, ember: false });
    this.licks = this.addPoints(lg, LICK_VERT, LICK_FRAG, 3, {
      uPx: { value: renderer.getPixelRatio() * renderer.domElement.height * 0.9 }, uT: this.timeU,
    });
    this.group.remove(this.licks);
    this.screen.add(this.licks);
    this.add(new THREE.SphereGeometry(0.99, 64, 48), GLASS_VERT, GLASS_FRAG, 7, {}, {
      side: THREE.FrontSide, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.own({ dispose: () => this.dropVideo() });
  }

  private ensureVideo() {
    if (this.video || this.failed) return;
    const v = document.createElement('video');
    v.src = `${import.meta.env.BASE_URL}video/campfire.mp4`;
    v.muted = true;            // the sound is the fireplace recording, played by the audio engine
    v.loop = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    v.addEventListener('error', () => {
      this.failed = true;
      this.dropVideo();
    });
    const tex = new THREE.VideoTexture(v);
    tex.colorSpace = THREE.NoColorSpace; // decoded in the shader, exactly once
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const onFrame = () => {
      this.hasFrame = true;
      this.vidU.value = tex;
    };
    const rvfc = (v as unknown as { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback;
    if (rvfc) rvfc.call(v, onFrame);
    else v.addEventListener('playing', onFrame, { once: true });
    this.video = v;
    this.tex = tex;
  }

  private dropVideo() {
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
    }
    this.tex?.dispose();
    this.video = null;
    this.tex = null;
  }

  /**
   * A touch: the fire flares warmer for a moment, and small flames spring up where it landed
   * (a tap: a little cluster; a drag: one now and then along the path).
   * dir = the touch on the ball, unit vector in this group's space.
   */
  stir(strength: number, dir?: THREE.Vector3) {
    this.gust = Math.min(0.6, this.gust + strength * 0.3);
    if (!dir) return;
    // where the touch is on the film's plane
    this.group.updateMatrixWorld(true);
    const p = this.screen.worldToLocal(this.group.localToWorld(this.tmp2.copy(dir).multiplyScalar(0.95)));
    const tap = strength > 0.7;
    if (!tap && this.sinceLick < 0.14) return;
    this.sinceLick = 0;
    // kept small and close to the touch: a flicker and a few sparks, never a blaze over the view
    let flames = tap ? 1 + (Math.random() < 0.5 ? 1 : 0) : (Math.random() < 0.5 ? 1 : 0);
    let embers = tap ? 3 + Math.round(Math.random() * 2) : 1;
    for (const f of this.lk) {
      if (flames + embers <= 0) break;
      if (f.life > 0) continue;
      const ember = flames <= 0;
      if (ember) embers--; else flames--;
      const a = Math.random() * Math.PI * 2, d = tap ? 0.01 + Math.random() * 0.035 : 0.01;
      f.ember = ember;
      f.x = p.x + Math.cos(a) * d;
      f.y = p.y + Math.sin(a) * d * 0.6;
      f.vx = (Math.random() - 0.5) * (ember ? 0.06 : 0.02);
      f.vy = ember ? 0.06 + Math.random() * 0.08 : 0.03 + Math.random() * 0.03;
      f.size = ember ? 0.018 + Math.random() * 0.014 : (tap ? 0.075 : 0.06) + Math.random() * 0.04;
      f.max = ember ? 0.9 + Math.random() * 0.9 : 0.8 + Math.random() * 0.6;
      f.life = f.max;
    }
  }

  /** dt in seconds; camLocal = the camera in this group's space (the film always faces it) */
  update(dt: number, camLocal: THREE.Vector3, calm: boolean) {
    this.ensureVideo();
    this.idle = 0;
    const v = this.video;
    if (v && v.paused && !document.hidden) void v.play().catch(() => { /* retried next frame */ });
    if (v) v.playbackRate = calm ? 0.85 : 1;
    // fade the film up once its first frame is in
    const k = 1 - Math.exp(-dt * 2.5);
    this.readyU.value += ((this.hasFrame ? 1 : 0) - this.readyU.value) * k;
    this.gust *= Math.exp(-dt * 1.6);
    this.glowU.value = this.gust;
    // the film faces the viewer and stays upright, whatever the ball's tilt
    this.group.updateMatrixWorld(true);
    this.screen.lookAt(this.group.localToWorld(this.tmp.copy(camLocal)));
    // turning the ball is looking into it from a new angle: the scene slides a little against
    // the turn, then settles back as the view comes to rest (the settled view follows slowly)
    const d = this.tmp.copy(camLocal).normalize();
    if (!this.viewBase) this.viewBase = d.clone();
    this.viewBase.lerp(d, 1 - Math.exp(-dt * 0.8)).normalize();
    // the difference, in the film's own left/right and up/down
    const q = this.invQ.copy(this.screen.quaternion).invert();
    const diff = this.tmp2.copy(d).sub(this.viewBase).applyQuaternion(q); // group space -> the film's plane
    const target = this.target.set(-diff.x, -diff.y).multiplyScalar(calm ? 0.45 : 0.7);
    target.clampLength(0, 0.06);
    // a soft spring, so it glides and eases rather than tracking stiffly
    const s = this.shiftU.value;
    this.shiftV.addScaledVector(target.sub(s), dt * 40).multiplyScalar(Math.exp(-dt * 9));
    s.addScaledVector(this.shiftV, dt);
    // the small flames: rise, drift, sway, burn out
    this.timeU.value = (this.timeU.value + dt) % 1000;
    this.sinceLick += dt;
    for (let i = 0; i < this.lk.length; i++) {
      const f = this.lk[i];
      if (f.life > 0) {
        f.life -= dt;
        f.vy += (f.ember ? 0.03 : 0.015) * dt;
        f.vx += (Math.random() - 0.5) * (f.ember ? 0.25 : 0.06) * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        if (f.x * f.x + f.y * f.y > 0.85) f.life = 0;   // never out past the glass
      }
      const alive = f.life > 0;
      this.lkPos[i * 3] = f.x;
      this.lkPos[i * 3 + 1] = f.y + f.size * 0.3;        // the sprite's root sits at the touch
      this.lkPos[i * 3 + 2] = 0.02;
      this.lkLife[i] = alive ? f.life / f.max : 0;
      this.lkSize[i] = f.size;
      this.lkKind[i] = f.ember ? 1 : 0;
    }
    const ga = this.licks.geometry.attributes;
    (ga.position as THREE.BufferAttribute).needsUpdate = true;
    (ga.aLife as THREE.BufferAttribute).needsUpdate = true;
    (ga.aSize as THREE.BufferAttribute).needsUpdate = true;
    (ga.aKind as THREE.BufferAttribute).needsUpdate = true;
  }

  /** called each frame while the Fireplace is not showing: pause the film after a moment */
  sleep(dt: number) {
    this.idle += dt;
    if (this.idle > 1 && this.video && !this.video.paused) this.video.pause();
  }
}
