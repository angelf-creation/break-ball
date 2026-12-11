import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { Creature } from './creature';

/**
 * Sky: a real sky inside a glass ball, built from three.js's own tools rather than painted:
 *  - the sky's colour is three.js's Sky add-on (the Preetham model of daylight scattering),
 *    on the inner wall of the ball: all of it is sky, hazy and pale low down, deep blue at the
 *    top; the sun is where the real sun is (Central European time, or the scrubbed hour);
 *  - the clouds are true volumes: a box of 3D noise (ImprovedNoise, generated in code) ray-
 *    marched in the shader and lit by the sun with self-shadowing, so they have bright tops,
 *    grey-blue undersides and silver edges against the sun, and drift and change shape slowly;
 *  - physically based glass (transmission, index of refraction) around it all.
 * A drag pushes the clouds along like wind and parts them; holding clears the sun a little.
 */

/** 3D noise for the clouds, tileable enough at this scale, made once */
function cloudTexture(size: number): THREE.Data3DTexture {
  const data = new Uint8Array(size * size * size);
  const perlin = new ImprovedNoise();
  const s = 4 / size;
  let i = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        // a few octaves: big heaps, their billows, and finer detail
        let v = 0, a = 1, f = 1, norm = 0;
        for (let o = 0; o < 4; o++) {
          v += a * perlin.noise(x * s * f, y * s * f, z * s * f);
          norm += a;
          a *= 0.5;
          f *= 2.03;
        }
        v = v / norm; // about -0.5..0.5
        data[i++] = Math.max(0, Math.min(255, (v * 0.5 + 0.5) * 255));
      }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const CLOUD_VERT = /* glsl */ `
uniform vec3 uCamLocal;
out vec3 vOrigin;
out vec3 vDirection;
void main(){
  vOrigin = uCamLocal;
  vDirection = position - uCamLocal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const CLOUD_FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;
in vec3 vOrigin;
in vec3 vDirection;
out vec4 outColor;
uniform sampler3D uMap;
uniform vec3 uSun;          // toward the sun (box space)
uniform vec3 uSunCol;
uniform vec3 uAmbTop;       // sky light from above
uniform vec3 uAmbLow;       // light bounced up from below
uniform vec3 uWind;         // how far the clouds have drifted
uniform vec4 uPart[4];      // where a drag parted them: xyz (box space), w = how much
uniform float uCover;       // how much of the sky is cloud
uniform float uSteps;
uniform float uW;
uniform vec3 uBoxScale;     // the box's size in the ball, to keep the clouds inside the glass
uniform vec3 uBoxPos;
vec2 hitBox(vec3 o, vec3 d){
  vec3 inv = 1.0 / d;
  vec3 t0 = (vec3(-0.5) - o) * inv, t1 = (vec3(0.5) - o) * inv;
  vec3 tmin = min(t0, t1), tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}
// One cumulus per cell of a loose grid (some cells empty sky): a broad base puff and a smaller
// one heaped on top, both rounded, so every cloud is a soft cauliflower heap with a flatter base.
float heap(vec3 p){
  vec2 g = (p.xz + uWind.xz) / 0.29;
  vec2 gi = floor(g);
  float best = -1.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++){
    vec2 c = gi + vec2(float(i), float(j));
    float hs = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
    if (hs < 0.52 - uCover * 1.2) continue;                       // clear sky between clouds
    vec2 off = vec2(fract(hs * 17.3), fract(hs * 31.7)) * 0.7 + 0.15;
    vec2 cxz = (c + off) * 0.29 - uWind.xz;
    float r = 0.1 + 0.09 * fract(hs * 7.1);
    float base = -0.28 + 0.36 * fract(hs * 3.3);                   // clouds at many heights
    vec3 cen = vec3(cxz.x, base + r * 0.55, cxz.y);
    vec3 d1 = (p - cen) * vec3(1.0, 1.35, 1.0);
    vec3 cen2 = cen + vec3((fract(hs * 5.3) - 0.5) * r, r * 0.6, (fract(hs * 9.1) - 0.5) * r);
    float cloud = max(r - length(d1), r * 0.68 - length((p - cen2) * vec3(1.0, 1.15, 1.0)));
    cloud = min(cloud, (p.y - base) * 3.0);                       // its own flat base
    best = max(best, cloud);
  }
  return best;
}
float density(vec3 p){
  vec3 q = p * vec3(1.7, 1.0, 1.7) + uWind;
  float n = texture(uMap, q * 1.4).r - 0.5;
  float d2 = texture(uMap, q * 3.6 + 0.37).r - 0.5;
  // billows: the surface of each heap broken up by noise
  float d = heap(p) + 0.07 * n + 0.035 * d2;
  for (int i = 0; i < 4; i++){
    vec3 dp = p - uPart[i].xyz;
    d -= uPart[i].w * 0.3 * exp(-dot(dp.xz, dp.xz) / 0.02);
  }
  vec3 b = p * uBoxScale + uBoxPos;                     // keep inside the glass
  d *= smoothstep(0.93, 0.8, length(b));
  return max(d, 0.0) * 40.0;
}
float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
void main(){
  vec3 rd = normalize(vDirection);
  vec2 b = hitBox(vOrigin, rd);
  if (b.x > b.y) discard;
  b.x = max(b.x, 0.0);
  float dt = (b.y - b.x) / uSteps;
  vec3 p = vOrigin + rd * (b.x + dt * 0.5);
  float T = 1.0;
  vec3 col = vec3(0.0);
  float mu = dot(rd, uSun);
  float phase = mix(hg(mu, 0.6), hg(mu, -0.2), 0.3) * 4.0;  // bright edges toward the sun
  for (int i = 0; i < 64; i++){
    if (float(i) >= uSteps) break;
    float d = density(p);
    if (d > 0.002){
      // light reaching this point through the cloud above it, toward the sun
      float dl = 0.0;
      for (int j = 1; j <= 4; j++) dl += density(p + uSun * 0.06 * float(j));
      float shadow = exp(-dl * 0.022);
      float powder = 1.0 - exp(-d * dt * 4.0);
      float h = p.y + 0.5;
      vec3 amb = mix(uAmbLow, uAmbTop, h);
      vec3 lit = uSunCol * shadow * (0.75 + phase) * (0.55 + 0.45 * powder) + amb;
      float a = 1.0 - exp(-d * dt);
      col += T * a * lit;
      T *= 1.0 - a;
      if (T < 0.02) break;
    }
    p += rd * dt;
  }
  outColor = vec4(col, (1.0 - T) * uW);
  if (outColor.a < 0.003) discard;
}`;

export class SkyBall extends Creature {
  private skyMat: THREE.ShaderMaterial;
  private cloudMat: THREE.ShaderMaterial;
  private glassMat: THREE.MeshPhysicalMaterial;
  private env: THREE.Texture;
  private tex: THREE.Data3DTexture;
  private clouds: THREE.Mesh;
  private wind = new THREE.Vector3();
  private push = new THREE.Vector2();
  private parts = Array.from({ length: 4 }, () => new THREE.Vector4());
  private partIdx = 0;
  private fading = true;

  constructor(U: Record<string, { value: unknown }>, renderer: THREE.WebGLRenderer, compact: boolean) {
    super(U);
    const g = this.group;

    // ---- the sky: three.js's Preetham sky, looked at on the inside of the ball
    const S = Sky.SkyShader as unknown as { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(S.uniforms), uW: { value: 0 }, uNight: { value: 0 }, uExposure: { value: 1 } },
      vertexShader: S.vertexShader
        .replace('varying vec3 vWorldPosition;', 'varying vec3 vWorldPosition;\nvarying vec3 vLocal;')
        .replace('vWorldPosition = worldPosition.xyz;', 'vWorldPosition = worldPosition.xyz;\n\t\t\tvLocal = position;')
        .replace('gl_Position.z = gl_Position.w; // set z to camera.far', ''),
      fragmentShader: S.fragmentShader
        .replace('varying vec3 vWorldPosition;', 'varying vec3 vWorldPosition;\nvarying vec3 vLocal;\nuniform float uW;\nuniform float uNight;\nuniform float uExposure;')
        // which way in the sky this point of the inner wall looks: the whole wall is sky, from
        // a little above the horizon (bottom of the ball) up to the zenith (top)
        .replace('vec3 direction = normalize( vWorldPosition - cameraPosition );', `vec3 lp = normalize( vLocal );
          float elev = mix( 0.06, 1.45, lp.y * 0.5 + 0.5 );
          vec2 az = normalize( lp.xz + vec2( 0.0, 1e-4 ) );
          vec3 direction = normalize( vec3( az.x * cos( elev ), sin( elev ), az.y * cos( elev ) ) );`)
        .replace('gl_FragColor = vec4( retColor, 1.0 );', `
          // Preetham's output is meant for a tone-mapped, gamma-encoded screen; this app draws in
          // linear light without tone mapping, so bring it into range: deeper, richer blue
          retColor = pow( max( retColor, 0.0 ), vec3( 2.0 ) ) * 0.95 * uExposure;
          // night: a deep blue, and stars
          vec3 nightC = mix( vec3( 0.012, 0.02, 0.05 ), vec3( 0.002, 0.004, 0.014 ), clamp( direction.y, 0.0, 1.0 ) );
          vec3 sc = direction * 90.0, si = floor( sc ), sf = fract( sc ) - 0.5;
          float st = step( 0.982, fract( sin( dot( si, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ) ) * exp( -dot( sf, sf ) * 26.0 ) * smoothstep( 0.0, 0.25, direction.y );
          nightC += vec3( 0.85, 0.9, 1.0 ) * st * 0.7;
          retColor = mix( retColor, nightC, uNight );
          gl_FragColor = vec4( retColor, uW );`),
      side: THREE.BackSide,
      transparent: true,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.97, 64, 40), this.skyMat);
    dome.renderOrder = 1;
    g.add(dome);

    // ---- the clouds: a layer of volume in the upper half of the ball
    this.tex = cloudTexture(compact ? 48 : 64);
    this.cloudMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      // the march clips itself to the inside of the glass; testing the box against the sky
      // wall behind it would hide most of it
      depthTest: false,
      uniforms: {
        uMap: { value: this.tex }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
        uAmbTop: { value: new THREE.Color(0.45, 0.55, 0.7) }, uAmbLow: { value: new THREE.Color(0.3, 0.32, 0.36) },
        uWind: { value: this.wind }, uPart: { value: this.parts }, uCover: { value: 0.12 }, uSteps: { value: compact ? 32 : 48 },
        uW: { value: 0 }, uCamLocal: { value: new THREE.Vector3() }, uBoxScale: { value: new THREE.Vector3(1.8, 1.1, 1.8) }, uBoxPos: { value: new THREE.Vector3(0, 0.02, 0) },
      },
    });
    this.clouds = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.cloudMat);
    this.clouds.scale.set(1.8, 1.1, 1.8);
    this.clouds.position.set(0, 0.02, 0);
    this.clouds.renderOrder = 7;
    g.add(this.clouds);

    // ---- the glass
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new THREE.Scene();
    const roomMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; void main(){ vec3 d = normalize(vP);
        vec3 c = mix(vec3(0.08, 0.1, 0.14), vec3(0.02, 0.04, 0.08), smoothstep(0.0, 0.8, d.y));
        c += vec3(1.0) * 2.0 * smoothstep(0.88, 0.95, dot(d, normalize(vec3(-0.6, 0.65, 0.45))));
        gl_FragColor = vec4(c, 1.0); }`,
    });
    const roomBall = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), roomMat);
    room.add(roomBall);
    this.env = pm.fromScene(room, 0.03).texture;
    roomBall.geometry.dispose();
    roomMat.dispose();
    pm.dispose();
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.02, transmission: 1, thickness: 0.1, ior: 1.46, envMap: this.env, envMapIntensity: 0.5,
      clearcoat: 0.6, clearcoatRoughness: 0.05, specularIntensity: 0.8, transparent: true, depthWrite: false,
    });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), this.glassMat);
    shell.renderOrder = 5;
    g.add(shell);
  }

  /** a touch or drag: a gust that pushes the clouds along and thins them where it passes */
  touch(dirLocal: THREE.Vector3, dx: number, dy: number) {
    this.push.x = Math.max(-1, Math.min(1, this.push.x + dx * 0.6));
    this.push.y = Math.max(-1, Math.min(1, this.push.y + dy * 0.3));
    // box space of the cloud layer
    const p = this.parts[this.partIdx];
    p.set((dirLocal.x * 0.9) / 1.8, (dirLocal.y * 0.9 - 0.02) / 1.1, (dirLocal.z * 0.9) / 1.8, 1);
    this.partIdx = (this.partIdx + 1) % this.parts.length;
  }

  /**
   * sunDir: toward the sun in the ball's own frame (y up); el: its elevation in degrees;
   * boost: 0..1 while held (the sun clears); camLocal: the camera in the ball's own frame.
   */
  update(dt: number, sunDir: THREE.Vector3, el: number, boost: number, camLocal: THREE.Vector3, calm: boolean) {
    if (!this.group.visible) return;
    const u = this.skyMat.uniforms;
    u.sunPosition.value.copy(sunDir).multiplyScalar(450000);
    const day = THREE.MathUtils.smoothstep(el, -6, 4);
    u.uNight.value = 1 - THREE.MathUtils.smoothstep(el, -14, -2);
    u.turbidity.value = 2.2;
    u.rayleigh.value = 2.0 + 1.0 * (1 - THREE.MathUtils.smoothstep(el, 2, 25));
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    u.uExposure.value = 1.0 + 0.35 * boost;
    // the clouds drift slowly on the wind, faster while pushed; parted gaps close again
    const k = calm ? 0.5 : 1;
    this.push.multiplyScalar(Math.exp(-dt * 0.6));
    this.wind.x += dt * (0.008 + 0.08 * this.push.x) * k;
    this.wind.z += dt * (0.003 + 0.03 * this.push.y) * k;
    this.wind.y += dt * 0.0015 * k;                                // shapes slowly form and dissolve
    this.parts.forEach((p) => (p.w *= Math.exp(-dt / 3)));
    const c = this.cloudMat.uniforms;
    c.uCamLocal.value.copy(camLocal).sub(this.clouds.position).divide(this.clouds.scale);
    const sunBox = c.uSun.value as THREE.Vector3;
    sunBox.set(sunDir.x / 1.8, sunDir.y / 1.1, sunDir.z / 1.8).normalize();
    // sunlight on the clouds: white high up, golden then rosy near the horizon, moonlight at night
    const warm = 1 - THREE.MathUtils.smoothstep(el, 2, 22);
    (c.uSunCol.value as THREE.Color).setRGB(1.0, 0.95 - 0.3 * warm, 0.88 - 0.5 * warm).multiplyScalar((0.12 + 0.9 * day) * (1 + 0.4 * boost));
    (c.uAmbTop.value as THREE.Color).setRGB(0.42, 0.5, 0.64).multiplyScalar(0.1 + 0.9 * day);
    (c.uAmbLow.value as THREE.Color).setRGB(0.24, 0.27, 0.34).multiplyScalar(0.1 + 0.9 * day);
    c.uCover.value = 0.17 - 0.08 * boost;
  }

  setWeight(w: number, dt = 0.016) {
    super.setWeight(w, dt);
    this.skyMat.uniforms.uW.value = w;
    this.cloudMat.uniforms.uW.value = w;
    const fading = w < 0.999;
    if (fading !== this.fading) {
      this.fading = fading;
      this.skyMat.transparent = fading; // opaque when fully there, so the glass refracts it
      this.skyMat.needsUpdate = true;
    }
    this.glassMat.opacity = w;
  }

  dispose() {
    super.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.skyMat.dispose();
    this.cloudMat.dispose();
    this.glassMat.dispose();
    this.tex.dispose();
    this.env.dispose();
  }
}
