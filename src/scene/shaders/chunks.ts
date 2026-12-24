/** Shared GLSL. Every material shares one uniforms object, so names must match. */

export const NOISE = /* glsl */ `
// Squares: never pow(x, 2.0), which is undefined for negative x (NaN on many phone GPUs)
float sq(float x){ return x * x; }
vec3 mod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x){ return mod289(((x * 34.0) + 1.0) * x); }
float snoise(vec2 v){
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
float hash12(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float fbm(vec2 p){
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++){ s += a * snoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
`;

/** Bubble Wrap lattice lookup, shared by the surface (domes) and the orb's shading. Needs nothing else. */
export const WRAP = /* glsl */ `
// a point on the sphere -> the nearest point of a Fibonacci lattice (scene/growth.ts
// makeSphereLattice): the map gives its index, the table its exact centre (xyz) and a value (w)
vec4 latticePoint(sampler2D map, sampler2D table, float n, vec3 d, out float idx){
  vec2 uv = vec2(atan(d.z, d.x) / 6.2831853 + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265);
  vec4 m = texture2D(map, uv);
  idx = floor(m.r * 255.0 + 0.5) + floor(m.g * 255.0 + 0.5) * 256.0;
  return texture2D(table, vec2((idx + 0.5) / n, 0.5));
}
uniform float uWrap;       // Bubble Wrap
uniform vec4 uWrapPull;    // xyz = where the finger pulls (object space), w = how hard (springy, can overshoot)
uniform vec3 uWrapDrag;    // how fast the finger moves across it (tangent, object space): the pull trails it
uniform sampler2D uWrapMap; // which bubble is nearest
uniform sampler2D uWrapTex; // per bubble: xyz = centre, w = how inflated (0 popped .. 1, a little over 1 in the squash)
uniform vec2 uWrapN;        // x = number of bubbles, y = bubble radius (radians)
// the bubble nearest to a direction on the ball, and how far from its centre (1 = its edge)
vec4 wrapBubble(vec3 d, out float rr){
  float idx;
  vec4 b = latticePoint(uWrapMap, uWrapTex, uWrapN.x, d, idx);
  rr = acos(clamp(dot(d, b.xyz), -1.0, 1.0)) / uWrapN.y;
  return b;
}
`;

/**
 * Orb surface: a unit-direction sphere displaced along its normal.
 * `dir` is always a unit vector in object space; +z faces the camera.
 */
export const SURFACE = /* glsl */ `
uniform float uTime;
uniform float uClock;
uniform float uRadius;
uniform float uBreath;
uniform float uSession;
uniform vec4 uRipples[8]; // xyz = hit direction * strength, w = start time
uniform vec3 uRippleParams; // spatial freq, speed (rad/s), decay
uniform float uRippleAmp;
uniform vec2 uJelly;
uniform vec2 uJellyV;    // the wobble's velocity: the body stretches along it
uniform float uJellyAmt;
uniform float uFluid;
uniform vec3 uFront;     // object-space direction toward the camera
uniform float uAperFlat; // Turrell window
uniform float uRings;    // Cruz-Diez latitude ridges
uniform float uRingFreq;
uniform float uSquash;     // marshmallow: puffed and flattened top and bottom
uniform vec3 uSonic;       // sound: x energy, y low energy, z tone 0..1
uniform float uSonicT;     // its own slow clock
uniform float uSonicAmt;   // how readily this material answers
uniform vec4 uDent;        // pillow: xyz = where it is pressed, w = how deep
uniform float uFerro;      // ferrofluid: how far the spikes are raised (weight * field)
uniform vec4 uFerroField;  // xyz = where the magnet is (object space), w = how focused it is
uniform sampler2D uFerroMap; // which spike is nearest (a sphere lattice, see WRAP)
uniform sampler2D uFerroTex; // per spike: xyz = its centre
uniform vec2 uFerroN;        // x = number of spikes, y = their spacing (radians)
${WRAP}
uniform float uWobble;     // soap bubble: the slow breathing jiggle of a floating film
uniform vec3 uFerroMotion;  // x = 0 broad merged humps .. 1 sharp spikes, y = the spikes' own sway clock, z = how much they sway

// Turrell's window: everything within this angle of the viewer is cut flat.
// cos(37 deg): the window spans 60 % of the ball's radius on screen.
#define APER_COS 0.8

// Polynomial smooth minimum: like min(a, b) but with a rounded join of width k.
float smin(float a, float b, float k){
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Artist morphs: slow shape changes driven by the form uniforms.
float orbForm(vec3 dir){
  float h = 0.0;
  // Turrell: replace the front cap with a plane, so a flat circular window faces you.
  // The join is rounded (smin), not a hard crease: a crease catches the light along
  // the mesh's triangle edges and shows as a white zigzag.
  float c = dot(dir, uFront);
  if (uAperFlat > 0.002) h += uAperFlat * smin(0.0, APER_COS / max(c, 0.3) - 1.0, 0.035);
  // Cruz-Diez: stepped ridges along lines of latitude
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  float w = sin(lat * uRingFreq * 2.0);
  h += uRings * 0.022 * smoothstep(-0.25, 0.25, w);
  return h;
}

// Pillow: a square cushion, thick in the middle, drawn in to its seam and corners, with
// soft gathers. Pressing sinks a wide hollow and pushes the filling up around it.
float cushionShape(vec3 dir){
  vec2 a = max(abs(dir.xy), vec2(1e-3));
  float sq2 = pow(pow(a.x, 3.2) + pow(a.y, 3.2), 0.625);
  float flat_ = dir.z / (0.66 - 0.1 * smoothstep(0.3, 0.75, a.x * a.y * 2.0));
  float r = 1.06 / sqrt(max(sq2 + flat_ * flat_, 1e-3));
  float corner = smoothstep(0.5, 1.0, a.x * a.y * 2.0);
  float edge = exp(-abs(dir.z) * 3.2);
  r += edge * 0.01 * snoise(dir.xy * 3.2 + dir.z) + corner * 0.008 * snoise(dir.xy * 5.0);
  r += 0.02 * exp(-dir.z * dir.z / 0.0008);         // piping along the seam
  r += 0.012 * snoise(dir.xy * 1.7 + dir.z);         // uneven filling
  return r - 1.0;
}
float dentShape(vec3 dir){
  float an = acos(clamp(dot(dir, uDent.xyz), -1.0, 1.0));
  return uDent.w * (-0.2 * exp(-an * an / 0.12) + 0.05 * exp(-(an - 0.68) * (an - 0.68) / 0.045));
}

// Ripples travel along great circles from each hit point.
float orbRipples(vec3 dir){
  float h = 0.0;
  for (int i = 0; i < 8; i++){
    vec4 rp = uRipples[i];
    float s = length(rp.xyz);
    if (s <= 0.0) continue;
    float age = uClock - rp.w;
    if (age < 0.0) continue;
    float d = acos(clamp(dot(rp.xyz / s, dir), -1.0, 1.0));
    d = sqrt(d * d + 0.012) - 0.11;                     // rounded at the centre: no pointed peak
    float front = age * uRippleParams.y;
    float mask = (1.0 - smoothstep(front - 0.1, front + 0.16, d)) * smoothstep(0.0, 0.22, age); // eases in and out
    h += s * sin(uRippleParams.x * (d - front)) * mask * exp(-age * uRippleParams.z) / (1.0 + d * 5.0);
  }
  return h * uRippleAmp;
}

// Ferrofluid (Rosensweig instability): the field lifts the liquid into a hexagonal lattice
// of peaks; surface tension rounds the troughs between them. Spike centres are a Fibonacci
// lattice baked into uFerroTex. The magnet (a touch) makes the nearest peaks taller.
float ferroHeight(vec3 dir){
  // the exact angle to the nearest spike's centre (not read from a filtered texture: that made
  // the height piecewise-linear between texels, so the finite-difference normals sparkled)
  float idx;
  vec4 c = latticePoint(uFerroMap, uFerroTex, uFerroN.x, dir, idx);
  float d = clamp(acos(clamp(dot(dir, c.xyz), -1.0, 1.0)) / (uFerroN.y * 0.47), 0.0, 1.0);
  float size = hash12(vec2(idx, 3.1)), phase = hash12(vec2(idx, 7.7));
  // per spike, so each spike grows as one piece toward the magnet
  float near = pow(max(dot(c.xyz, uFerroField.xyz), 0.0), 3.0);
  float amp = mix(1.0, 0.3 + 1.25 * near, uFerroField.w) * (0.75 + 0.5 * size);
  // after the reference video: each spike rises and sinks on its own slow beat, out of step
  float own = sin(uFerroMotion.y + phase * 6.2831853);
  amp *= 1.0 + uFerroMotion.z * own;
  // every shape below reaches exactly zero, with zero slope, before the cell's edge, so
  // neighbouring spikes always meet on the same smooth trough
  float spike = 0.2 * pow(1.0 - d, 2.4);
  float hump = 0.06 * sq(1.0 - d * d);
  float sharp = clamp(uFerroMotion.x * (0.85 + 0.25 * own), 0.0, 1.0);
  return uFerro * (amp * mix(hump, spike, sharp) - 0.014);
}

// Radial displacement as a fraction of the radius.
float orbDisp(vec3 dir){
  float h = orbForm(dir) + orbRipples(dir);
  if (uSquash > 0.002) h += uSquash * (cushionShape(dir) + dentShape(dir));
  // jelly: squash and stretch, volume kept (each term averages to zero over the sphere).
  // The spring's offset pushes one side in and flattens the body along the push, bulging it
  // across; its velocity stretches it along the way it is moving, so a flick reads as a stretch
  // and the rebound as a squash. Lengths are softened near rest, so there is no sharp corner.
  if (uJellyAmt > 0.002){
    float jo = dot(uJelly, uJelly), jv = dot(uJellyV, uJellyV);
    float co = dot(dir.xy, uJelly), cv = dot(dir.xy, uJellyV);
    float squash = co * co / sqrt(jo + 0.0004) - sqrt(jo) * 0.33;
    float stretch = cv * cv / sqrt(jv + 0.01) - sqrt(jv) * 0.33;
    h += (co * 0.5 - squash * 0.55 + stretch * 0.045 + jo * 1.2 * (dir.z * dir.z - 0.33)) * uJellyAmt;
  }
  // sound: gentle standing waves after Chladni / singing bowls: rings from the front, crossed by
  // a few spokes when a pure tone is playing. Small and slow, never a spike.
  if (uSonicAmt > 0.002 && uSonic.x > 0.002){
    float th = acos(clamp(dir.z, -1.0, 1.0)), az = atan(dir.y, dir.x);
    float w1 = sin(th * (12.0 + 12.0 * uSonic.z) - uSonicT);
    float w2 = cos(az * 6.0) * sin(th * 9.0) * sin(uSonicT * 0.6);
    h += uSonicAmt * uSonic.x * 0.0065 * (mix(w1, w1 * 0.6 + w2, uSonic.z)) * smoothstep(0.05, 0.4, th);
  }
  // Bubble Wrap: a puffy bag. Squashed a little front to back, sealed top and bottom in flat
  // pressed seams; each bubble a low dome, sunk into a hollow once popped
  if (uWrap > 0.002){
    float rr;
    vec4 b = wrapBubble(dir, rr);
    float ay = abs(dir.y);
    float seam = smoothstep(0.7, 0.76, ay);
    float cap = sqrt(max(1.0 - rr * rr, 0.0)) * (1.0 - seam);
    float inf = clamp(b.w, 0.0, 1.2);
    h += uWrap * (0.03 * inf * cap - 0.035 * (1.0 - min(inf, 1.0)) * cap);
    h += uWrap * (-0.08 * dir.z * dir.z + 0.03 * dir.x * dir.x - 0.025 * exp(-sq((ay - 0.78) / 0.04)) - 0.03 * smoothstep(0.8, 0.97, ay));
    // the finger's pull: the bag rises toward it like ferrofluid toward a magnet, a soft peak with
    // the plastic around it drawn in a little (the air has to come from somewhere)
    if (abs(uWrapPull.w) > 0.002){
      float an = acos(clamp(dot(dir, uWrapPull.xyz), -1.0, 1.0));
      h += uWrap * uWrapPull.w * (0.15 * exp(-an * an / 0.05) - 0.035 * exp(-an * an / 0.3));
    }
  }
  // soap bubble: a floating bubble is never still; a few low, slow modes of jiggle
  if (uWobble > 0.002){
    float tw = uTime;
    h += uWobble * (0.012 * sin(tw * 0.9) * (1.5 * dir.y * dir.y - 0.5)
                  + 0.008 * sin(tw * 1.27 + 1.3) * dir.x * dir.z * 2.0
                  + 0.006 * sin(tw * 0.71 + 2.1) * (dir.x * dir.x - dir.z * dir.z));
  }
  // water: slow large-scale sloshing
  // slow, large, smooth swells (liquid chrome moves slowly and stays a ball)
  h += uFluid * 0.028 * snoise(vec2(dir.x + dir.z * 0.7, dir.y) * 1.1 + vec2(uTime * 0.035, -uTime * 0.025));
  // (the session breath scales the whole orb in OrbScene, not the surface)
  return h;
}

float orbR(){ return uRadius; }
vec3 orbPos(vec3 dir){
  if (uFerro > 0.002){
    // spikes lean toward the magnet, the taller the more
    float fh = ferroHeight(dir);
    vec3 m = uFerroField.xyz;
    vec3 lean = (m - dir * dot(m, dir)) * uFerroField.w * 0.55 * max(fh, 0.0);
    return (dir * (1.0 + orbDisp(dir) + fh) + lean) * orbR();
  }
  vec3 p = dir * orbR() * (1.0 + orbDisp(dir));
  if (uWrap > 0.002 && abs(uWrapPull.w) > 0.002){
    // drawn sideways after a moving finger, like taffy: the peak leans and stretches along the drag
    float an = acos(clamp(dot(dir, uWrapPull.xyz), -1.0, 1.0));
    float g = exp(-an * an / 0.07);
    vec3 dT = uWrapDrag - dir * dot(uWrapDrag, dir);
    p += dT * g * uWrap * clamp(uWrapPull.w, 0.0, 1.2) * orbR();
  }
  return p;
}
vec3 orbNormal(vec3 dir){
  vec3 up = abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(up, dir));
  vec3 t2 = cross(dir, t1);
  float e = 0.004;
  vec3 p0 = orbPos(dir);
  vec3 pa = orbPos(normalize(dir + t1 * e));
  vec3 pb = orbPos(normalize(dir + t2 * e));
  vec3 n = normalize(cross(pa - p0, pb - p0));
  return dot(n, dir) < 0.0 ? -n : n;
}
`;

/** Palette + lighting uniforms used by every shading pass. */
export const LOOK = /* glsl */ `
uniform vec3 uPal0;
uniform vec3 uPal1;
uniform vec3 uPal2;
uniform vec3 uPal3;
uniform vec3 uLightColor;
uniform float uLightInt;
uniform vec3 uAmbient;
uniform vec3 uLightDir;
uniform float uGanz;

// Period is 2 in t: an angle term must step by a multiple of 2 at the atan
// wrap (use atan(...) / PI, not / 2PI) or a seam appears on the left.
vec3 palette(float t){
  t = abs(fract(t * 0.5) * 2.0 - 1.0);
  vec3 c = mix(uPal0, uPal1, smoothstep(0.0, 0.333, t));
  c = mix(c, uPal2, smoothstep(0.333, 0.666, t));
  c = mix(c, uPal3, smoothstep(0.666, 1.0, t));
  return c;
}

// Generator 2 (structural colour): thin-film interference, as on an oil slick
// or soap bubble. cosI = cos(view angle), d = film thickness in nm. Returns the
// reflectance per channel (R, G, B at 650 / 532 / 450 nm), 0..1.
vec3 thinFilm(float cosI, float d){
  float n = 1.38;
  float cosT = sqrt(max(1.0 - (1.0 - cosI * cosI) / (n * n), 0.0));
  vec3 phase = 6.2831853 * 2.0 * n * d * cosT / vec3(650.0, 532.0, 450.0);
  return 0.5 + 0.5 * cos(phase);
}
`;

/**
 * The luminous field behind the orb. Shared by the backdrop (full screen) and
 * the orb itself, which samples it at a refracted screen position, so glass
 * bends the real background. Needs NOISE.
 */
export const FIELD = /* glsl */ `
uniform vec3 uFieldA;
uniform vec3 uFieldB;
uniform vec3 uFieldC;
uniform vec3 uFieldD;
uniform vec3 uFieldDeep;
uniform float uFieldTime;
uniform float uFieldLevel;
uniform float uAspect;
uniform vec2 uCenter;   // orb centre, screen uv
uniform float uOrbR;    // orb radius, fraction of screen height
uniform vec3 uBleed;    // colour of the light the orb spills into the field
uniform float uBleedAmt;
uniform float uGeoLight;  // Eliasson: the lamp in the geodesic sphere throws its frame onto the room

// Eliasson's geodesic spheres: steel struts along six families of parallel circles (one family
// round each of the icosahedron's six axes), which cross into a web of small triangles.
// n = circles per unit, hw = strut half-width (in circle spacings), soft = extra blur.
// Returns x = strut 0..1, y and z = two random numbers for the cell under it.
float geoStrut(float f, float hw, float soft){
  float e = abs(fract(f + 0.5) - 0.5);
  float fw = fwidth(f);
  float w = fw + soft;
  return (1.0 - smoothstep(hw - w, hw + w, e)) * (1.0 - smoothstep(0.25, 0.5, fw));
}
vec4 geoLattice(vec3 d, float n, float hw, float soft){
  // + 0.5: each family's poles fall inside a cell, not on a strut shrunk to a dark disc
  float f0 = dot(d, vec3(0.0, 0.5257, 0.8507)) * n + 0.5;
  float f1 = dot(d, vec3(0.0, 0.5257, -0.8507)) * n + 0.5;
  float f2 = dot(d, vec3(0.5257, 0.8507, 0.0)) * n + 0.5;
  float f3 = dot(d, vec3(-0.5257, 0.8507, 0.0)) * n + 0.5;
  float f4 = dot(d, vec3(0.8507, 0.0, 0.5257)) * n + 0.5;
  float f5 = dot(d, vec3(-0.8507, 0.0, 0.5257)) * n + 0.5;
  float st = max(max(max(geoStrut(f0, hw, soft), geoStrut(f1, hw, soft)), max(geoStrut(f2, hw, soft), geoStrut(f3, hw, soft))),
                 max(geoStrut(f4, hw, soft), geoStrut(f5, hw, soft)));
  vec3 a = floor(vec3(f0, f2, f4)), b = floor(vec3(f1, f3, f5));
  return vec4(st, hash12(a.xy + a.z * 7.13 + b.x * 3.1), hash12(b.yz + a.x * 5.7 + 11.0), 0.0);
}
// one pane of his glass: mostly deep and bright blues, some clear, now and then gold;
// dichroic, so the colour slides as the angle changes
vec3 geoGlass(float h, float h2, float NdV){
  vec3 c = h2 < 0.38 ? vec3(0.04, 0.12, 0.62) : (h2 < 0.68 ? vec3(0.12, 0.48, 0.95) : (h2 < 0.9 ? vec3(0.7, 0.78, 0.9) : vec3(0.95, 0.72, 0.22)));
  vec3 film = thinFilm(NdV, 260.0 + 340.0 * h);
  return mix(c, c * 0.4 + film * vec3(0.55, 0.7, 1.0), 0.35);
}
uniform float uStudio;   // Pashgian: a soft studio sweep with a coloured cast shadow
uniform vec4 uAura;       // light moving around the ball: xy = its offset, z = strength, w = held breath 0..1
uniform vec4 uMeteor;     // falling star: xy = start (orb radii, screen-aligned), z = heading, w = progress 0..1
uniform vec4 uMeteorB;    // x = path length, y = brightness, z = on
uniform vec4 uBreathGlow;  // session: rgb = the breath's colour (warm in, cool out), w = how much
uniform float uBreathSpin; // session: where the glow is in its slow circle round the orb
uniform vec4 uSceneArt;   // artist over the scene materials: y = Turrell's light wash, z = how much

// A falling star, in orb radii around the orb's centre: a thin bright head and a short
// tail that fades, brightening then dying away over its flight.
float meteor(vec2 q){
  if (uMeteorB.z < 0.5) return 0.0;
  vec2 dir = vec2(cos(uMeteor.z), sin(uMeteor.z));
  float pr = uMeteor.w;
  vec2 head = uMeteor.xy + dir * uMeteorB.x * pr;
  float tail = uMeteorB.x * (0.18 + 0.22 * pr);
  vec2 v = q - head;
  float along = -dot(v, dir);                 // 0 at the head, tail behind it
  float perp = abs(dot(v, vec2(-dir.y, dir.x)));
  float inTail = smoothstep(tail, 0.0, along) * step(-0.012, along);
  float core = exp(-perp * perp / 0.00007) + 0.3 * exp(-perp * perp / 0.0008);
  float headGlow = exp(-dot(v, v) / 0.0002) * 0.8;
  float fade = smoothstep(0.0, 0.12, pr) * (1.0 - smoothstep(0.55, 1.0, pr));
  return (core * inTail * inTail + headGlow) * fade * uMeteorB.y;
}


// The active artist over a full scene (Snowfall, Starfall, Ink): the light keeps its
// shape, but takes on the artist's palette; for Turrell, a soft colour-field wash drifts over
// everything and the lamps' and stars' light bleeds out into the field.
vec3 artistGrade(vec3 c, vec2 o, float amt){
  if (amt < 0.002) return c;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 pal = palette(0.15 + sqrt(max(l, 0.0)) * 1.1) * (l * 1.4 + 0.012);
  vec3 g = mix(c, pal, 0.55);
  if (uSceneArt.y > 0.002){
    float t = uFieldTime * 0.008;
    vec3 field = palette(t + 0.12 * o.y + 0.15 * snoise(o * 0.25 + vec2(t, -t)));
    vec3 wash = field * (0.035 + 0.5 * l) + field * smoothstep(0.01, 0.3, l) * 0.25;
    g = mix(g, g * 0.35 + wash, uSceneArt.y * 0.8);
  }
  return mix(c, g, amt);
}

float fieldBlob(vec2 q, vec2 c, float s){
  vec2 d = q - c;
  return exp(-dot(d, d) / (s * s));
}

// Large, soft, slowly drifting colour fields over the whole frame.
vec3 fieldColor(vec2 uv){
  float t = uFieldTime;
  vec2 q = (uv - 0.5) * vec2(uAspect, 1.0);
  // low-frequency domain warp so the fields read as light, not circles
  q += 0.18 * vec2(snoise(q * 0.9 + vec2(t * 0.05, 1.7)), snoise(q * 0.9 + vec2(-3.1, t * 0.04)));
  float ax = max(uAspect, 1.0) * 0.55;
  vec2 cA = vec2(-ax + 0.25 * sin(t * 0.031), 0.32 + 0.12 * cos(t * 0.027));
  vec2 cB = vec2( ax - 0.2 * cos(t * 0.023), -0.28 + 0.14 * sin(t * 0.035));
  vec2 cC = vec2( 0.35 * sin(t * 0.019 + 2.0) * ax, 0.5 + 0.1 * sin(t * 0.041));
  vec2 cD = vec2(-0.3 * cos(t * 0.017 + 1.0) * ax, -0.55 + 0.1 * cos(t * 0.029));
  vec3 c = uFieldDeep;
  c += uFieldA * fieldBlob(q, cA, 0.62);
  c += uFieldB * fieldBlob(q, cB, 0.68);
  c += uFieldC * fieldBlob(q, cC, 0.48) * 0.8;
  c += uFieldD * fieldBlob(q, cD, 0.52) * 0.8;
  c *= uFieldLevel;
  // the orb's light bleeds past its silhouette
  float d = length((uv - uCenter) * vec2(uAspect, 1.0)) / max(uOrbR, 1e-3);
  c += uBleed * uBleedAmt * (exp(-max(d - 0.9, 0.0) * 1.7) * 0.75 + exp(-max(d - 0.9, 0.0) * 0.55) * 0.25);
  // a pool of light that travels slowly around the ball and swells while the breath is held
  vec2 ad = (uv - uCenter) * vec2(uAspect, 1.0) / max(uOrbR, 1e-3);
  float a1 = length(ad - uAura.xy);
  c += mix(uBleed, vec3(1.0, 0.95, 0.86), 0.25 + 0.2 * uAura.w) * uAura.z * exp(-a1 * a1 * 0.55);
  c += mix(uBleed, vec3(1.0, 0.96, 0.9), 0.4) * uAura.w * 0.16 * exp(-max(d - 0.85, 0.0) * 1.15);
  // a meditation session: a soft, blurry light circling slowly round the orb, warm while
  // breathing in, cool while breathing out
  if (uBreathGlow.w > 0.001){
    float ga = atan(ad.y, ad.x);
    float ring = exp(-sq((length(ad) - 1.3) / 0.6));
    float lobes = 0.5 + 0.35 * cos(ga - uBreathSpin) + 0.2 * cos(2.0 * ga + uBreathSpin * 0.6 + 1.0);
    c += uBreathGlow.rgb * ring * max(lobes, 0.0) * uBreathGlow.w;
  }
  // Eliasson: the lamp inside the geodesic sphere throws its frame and its coloured glass
  // onto the room, enlarged and soft: shards of blue and gold light crossed by strut shadows
  if (uGeoLight > 0.002){
    float rr = length(ad);
    float ga = uFieldTime * 0.006;
    vec3 dd = normalize(vec3(ad, 1.25));
    dd.xz = mat2(cos(ga), -sin(ga), sin(ga), cos(ga)) * dd.xz;
    vec4 L = geoLattice(dd, 4.0, 0.03, 0.06);
    float fall = smoothstep(0.95, 1.2, rr) * exp(-max(rr - 1.0, 0.0) * 2.6);
    float glassy = step(0.3, L.y);
    vec3 shard = mix(vec3(1.0, 0.95, 0.85), geoGlass(L.y, L.z, 0.8) * 1.4, glassy);
    c = c * (1.0 - 0.2 * L.x * fall * uGeoLight) + shard * (1.0 - L.x) * fall * 0.06 * uGeoLight;
  }
  // gentle vignette keeps dark areas at the frame edges
  vec2 e = uv - 0.5;
  c *= 1.0 - 0.55 * smoothstep(0.25, 0.75, length(e * vec2(1.0, 1.15)));
  // product-shot studio (Pashgian): a soft pale sweep, darker toward the frame edges (so
  // the HUD stays readable), with the ball's shadow and the coloured light it focuses
  if (uStudio > 0.001){
    vec2 q2 = (uv - 0.5) * vec2(uAspect, 1.0);
    // lit only around the orb; falls to dark toward the frame edges where the HUD panels sit
    vec2 oc = (uv - uCenter) * vec2(uAspect, 1.0);
    float vg = 1.0 - smoothstep(0.15, 0.62, length(oc * vec2(0.95, 1.05)));
    vec3 st = mix(vec3(0.05, 0.05, 0.055), vec3(0.52, 0.51, 0.5), vg);
    vec2 o = (uv - uCenter) * vec2(uAspect, 1.0) / max(uOrbR, 1e-3); // in orb radii
    vec2 sq = (o - vec2(-0.8, -1.06)) / vec2(1.4, 0.3);
    st *= 1.0 - 0.5 * exp(-dot(sq, sq) * 1.2);
    vec2 kq = (o - vec2(-0.5, -0.99)) / vec2(0.42, 0.1);
    st += mix(uPal2, uPal3, 0.4) * exp(-dot(kq, kq) * 1.4) * 0.45; // light gathered through the glass
    c = mix(c, st, uStudio);
  }
  return c;
}
`;

/**
 * Dispersion: light split into its components. Built for Mary Corse's
 * retroreflective microspheres (each glass bead is a tiny prism).
 * Needs NOISE (hash12).
 */
export const DISPERSION = /* glsl */ `
// x: 0 = violet (~400 nm) .. 1 = deep red (~700 nm) -> linear RGB, smooth fit
vec3 spectral(float x){
  x = clamp(x, 0.0, 1.0);
  vec3 c = vec3(
    smoothstep(0.42, 0.72, x) * (1.0 - 0.45 * smoothstep(0.88, 1.0, x)) + 0.32 * (1.0 - smoothstep(0.0, 0.16, x)),
    exp(-sq((x - 0.52) / 0.17)),
    exp(-sq((x - 0.16) / 0.15))
  );
  return c;
}

// A field of glass beads on a grid (cells per unit of uv). A share of them
// (amount, 0..1) catch the light and each throws one spectral colour that
// shifts with phase (feed it a view / light angle). Beads finer than a pixel
// fade to their average glow, so the sparkle never aliases into noise.
vec3 beadSparkle(vec2 uv, float cells, float phase, float amount){
  vec2 g = uv * cells;
  vec2 id = floor(g);
  vec2 f = fract(g) - 0.5;
  float h = hash12(id);
  float h2 = hash12(id + 17.31);
  float on = step(1.0 - amount, h);
  vec3 hue = spectral(fract(h2 * 3.7 + phase));
  float dotm = 1.0 - smoothstep(0.06, 0.3, length(f + (vec2(h, h2) - 0.5) * 0.3));
  float aa = 1.0 - smoothstep(0.35, 0.9, fwidth(g.x));
  return hue * on * mix(0.22, dotm, aa) * 1.8;
}
`;
