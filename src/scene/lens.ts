/**
 * Glass lenses for the HUD, drawn by the orb's own renderer: the page behind the controls is the
 * scene, so the scene bends its own frame under them. Always in step with the moving orb, no extra
 * WebGL context, and nothing drawn (the pass is off) while no lens is showing.
 *
 * Two lenses at most, one per slot:
 *  - 'tab'    the phone tab bar's selected tab: travels between tabs, stretching as it goes
 *  - 'button' a top-bar button under the pointer: swells a little on hover, more while pressed
 *
 * The HUD writes where a lens should be (client CSS pixels) into `lensTargets`; the scene springs
 * each lens there every frame. Plain objects, not store state, so a lens never re-renders React.
 */

export type LensSlot = 'tab' | 'button';
export const LENS_SLOTS: LensSlot[] = ['tab', 'button'];

export interface LensTarget {
  /** client rect of the control the lens sits under, CSS px */
  x: number;
  y: number;
  w: number;
  h: number;
  /** corner radius in CSS px; Infinity = a full pill */
  radius: number;
  /** show it; when false it fades out where it is */
  on: boolean;
  /** 0 resting (hover, selected), 1 pressed: the lens swells */
  press: number;
  /** travel between targets (the tab lens) or appear in place (the button lens) */
  travel: boolean;
}

const blank = (travel: boolean): LensTarget => ({ x: 0, y: 0, w: 0, h: 0, radius: Infinity, on: false, press: 0, travel });
export const lensTargets: Record<LensSlot, LensTarget> = { tab: blank(true), button: blank(false) };

/** Put a lens under `el` (or hide it). Cheap: one rect read, no React state. */
export function aimLens(slot: LensSlot, el: Element | null, on: boolean, opts?: { press?: number; radius?: number }) {
  const t = lensTargets[slot];
  if (el) {
    const r = el.getBoundingClientRect();
    t.x = r.left;
    t.y = r.top;
    t.w = r.width;
    t.h = r.height;
  }
  if (opts?.radius !== undefined) t.radius = opts.radius;
  t.press = opts?.press ?? 0;
  t.on = on && !!el;
}

/**
 * The lens pass: runs after bloom, before the output transform (linear light). Each lens is a
 * rounded slab of clear glass: flat in the middle, curving down at the rim. The middle magnifies a
 * little; toward the rim the picture is pulled inward and split by wavelength, the way a thick
 * glass edge bends it; a thin rim catches the light from the upper left and a soft shade sits
 * inside the lower edge.
 */
export const lensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: [1, 1] },
    // per lens: centre x, y (buffer px, y up), half width, half height
    uRect: { value: [0, 0, 1, 1, 0, 0, 1, 1] },
    // per lens: amount (0 = none), magnification, bend, corner radius (buffer px)
    uLook: { value: [0, 1.1, 1, 1, 0, 1.1, 1, 1] },
  },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform vec4 uRect[2];
uniform vec4 uLook[2];
varying vec2 vUv;
float slab(vec2 p, vec2 b, float r){
  r = min(r, min(b.x, b.y));
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// one lens over the frame: returns the colour and how much of it covers this pixel
vec4 lens(vec4 R, vec4 K){
  vec2 p = vUv * uRes - R.xy;
  float d = slab(p, R.zw, K.w);
  if (K.x < 0.001 || d > 2.0) return vec4(0.0);
  // the rim's outward normal, from the shape's own gradient
  vec2 n = normalize(vec2(slab(p + vec2(1.0, 0.0), R.zw, K.w) - slab(p - vec2(1.0, 0.0), R.zw, K.w),
                          slab(p + vec2(0.0, 1.0), R.zw, K.w) - slab(p - vec2(0.0, 1.0), R.zw, K.w)) + 1e-6);
  // how far in from the rim, across the curved band (0 at the rim, 1 where the top goes flat)
  float band = min(R.z, R.w) * 0.85;
  float s = clamp(-d / band, 0.0, 1.0);
  float curve = (1.0 - s) * (1.0 - s);
  // magnified in the middle, pulled in toward the rim; red bends a touch less than blue
  vec2 q = p / K.y;
  vec2 pull = n * curve * band * 0.55 * K.z;
  vec3 col;
  col.r = texture2D(tDiffuse, (R.xy + q - pull * 0.94) / uRes).r;
  col.g = texture2D(tDiffuse, (R.xy + q - pull) / uRes).g;
  col.b = texture2D(tDiffuse, (R.xy + q - pull * 1.07) / uRes).b;
  // clear glass catches a little light of its own
  col += vec3(0.012, 0.012, 0.016) * (1.0 - curve);
  // the rim: bright where it faces the light (upper left), a soft shade inside the lower edge
  float rimLine = 1.0 - smoothstep(0.35, 1.25, abs(d + 0.9));
  float facing = max(dot(n, normalize(vec2(-0.55, 0.85))), 0.0);
  col += vec3(0.62, 0.6, 0.7) * rimLine * (0.3 + 0.7 * facing * facing);
  col += vec3(0.16, 0.15, 0.2) * curve * facing * 0.6;
  col *= 1.0 - 0.22 * curve * max(dot(n, vec2(0.3, -0.95)), 0.0);
  return vec4(col, (1.0 - smoothstep(-0.75, 0.75, d)) * K.x);
}
void main(){
  vec4 base = texture2D(tDiffuse, vUv);
  vec3 c = base.rgb;
  vec4 a = lens(uRect[0], uLook[0]);
  c = mix(c, a.rgb, a.a);
  vec4 b = lens(uRect[1], uLook[1]);
  c = mix(c, b.rgb, b.a);
  gl_FragColor = vec4(c, base.a);
}`,
};
