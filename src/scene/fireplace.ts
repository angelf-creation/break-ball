import * as THREE from 'three';
import { Creature } from './creature';

/**
 * Fireplace: the campfire film (a lake at dusk, a fire of split logs) seen inside a glass ball,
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
uniform float uW, uReady, uGlow;
uniform sampler2D uVid;
varying vec2 vQ;
void main(){
  float r = length(vQ);
  if (r > 1.0) discard;
  // a ball lens: the centre is magnified a little, the picture squeezes toward the rim
  vec2 q = vQ * (0.84 + 0.16 * r * r);
  vec2 uv = 0.5 + 0.5 * q;
  // the video frame is sRGB: decode it here (the browser hands video frames over undecoded)
  vec3 e = texture2D(uVid, uv).rgb;
  vec3 c = mix(e / 12.92, pow((e + 0.055) / 1.055, vec3(2.4)), step(0.04045, e));
  // thick glass darkens and cools toward the rim; a touch warms the fire up for a moment
  float rim = smoothstep(0.62, 1.0, r);
  c *= 1.0 - 0.55 * rim * rim;
  c = mix(c, c * vec3(0.92, 0.96, 1.05), rim * 0.5);
  c *= 1.0 + uGlow * 0.35 * vec3(1.0, 0.75, 0.45);
  // dark glass until the first frame is in, then the film fades up
  c = mix(vec3(0.02, 0.018, 0.022), c, uReady);
  gl_FragColor = vec4(c, uW);
}`;

const GLASS_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vWp;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWp = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const GLASS_FRAG = /* glsl */ `
uniform float uW;
varying vec3 vN;
varying vec3 vWp;
void main(){
  // clear front glass: a soft window reflected in it (Fresnel, strongest at the rim)
  vec3 V = normalize(cameraPosition - vWp);
  vec3 N = normalize(vN);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fr = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  vec3 wc = normalize(vec3(-0.55, 0.5, 0.67));
  vec3 wu = normalize(cross(vec3(0.0, 1.0, 0.0), wc));
  vec3 wv = cross(wc, wu);
  float wf = dot(R, wc);
  vec2 q = vec2(dot(R, wu), dot(R, wv)) / max(wf, 0.2);
  float win = smoothstep(0.2, 0.1, abs(q.x)) * smoothstep(0.42, 0.28, abs(q.y)) * step(0.0, wf);
  vec3 c = (vec3(0.05, 0.05, 0.06) + vec3(1.0, 0.98, 0.95) * win * 1.6) * fr;
  // premultiplied: added light on top of the film, never a haze over it
  gl_FragColor = vec4(c * uW, 0.0);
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

  constructor(U: Uniforms, _renderer: THREE.WebGLRenderer, _compact: boolean) {
    super(U);
    // a 1x1 dark pixel until the film is in
    const dark = new THREE.DataTexture(new Uint8Array([5, 4, 5, 255]), 1, 1);
    dark.needsUpdate = true;
    this.own(dark);
    this.vidU.value = dark;
    this.screen = this.add(new THREE.CircleGeometry(0.985, 96), SCREEN_VERT, SCREEN_FRAG, 2,
      { uVid: this.vidU, uReady: this.readyU, uGlow: this.glowU }, { side: THREE.FrontSide, depthWrite: false });
    this.add(new THREE.SphereGeometry(0.99, 64, 48), GLASS_VERT, GLASS_FRAG, 7, {}, {
      side: THREE.FrontSide, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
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

  /** a touch stirs the fire: it flares warmer for a moment */
  stir(strength: number) {
    this.gust = Math.min(1, this.gust + strength);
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
  }

  /** called each frame while the Fireplace is not showing: pause the film after a moment */
  sleep(dt: number) {
    this.idle += dt;
    if (this.idle > 1 && this.video && !this.video.paused) this.video.pause();
  }
}
