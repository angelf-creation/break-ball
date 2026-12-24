import { NOISE, SURFACE, LOOK, FIELD, DISPERSION, WRAP } from './chunks';

export const orbVertex = /* glsl */ `
${NOISE}
${SURFACE}
varying vec3 vDir;   // undisplaced object-space direction
varying vec3 vVDir;  // undisplaced direction in view space (drives the front projection)
varying vec3 vNv;    // displaced normal in view space
varying vec3 vWorld;
varying vec3 vN;
void main(){
  vec3 dir = normalize(position);
  vec3 pos = orbPos(dir);
  vec3 n = orbNormal(dir);
  vDir = dir;
  vVDir = normalize(mat3(modelViewMatrix) * dir);
  vNv = normalize(normalMatrix * n);
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const orbFragment = /* glsl */ `
${NOISE}
${WRAP}
${LOOK}
${FIELD}
${DISPERSION}
// two soft octaves: large shapes without the fine crinkle of fbm
float fbm2(vec2 p){ return 0.66 * snoise(p) + 0.34 * snoise(p * 2.1 + 17.1); }
uniform float uTime;
uniform sampler2D uVideo;
uniform float uVideoOn;
uniform float uVideoMix;
uniform vec2 uVidCenter;
uniform vec2 uVidRadius;
// Generator mix, blended from the material presets in data/materials.ts.
uniform float uOrigin;  // the animation on the skin
uniform float uRefract; // 1: lens refraction of the far wall + field behind
uniform float uAbsorb;  // 1: Beer-Lambert density through the body
uniform float uClarity; // 1: see-through shell (interior particles / fog show)
uniform float uCaustic; // 1: moving caustics (water)
uniform float uFilm;    // 2: thin-film rim
uniform float uSoft;    // 6: wrapped light / subsurface
uniform mat3 uViewRot;      // object -> view rotation: patterns live on the surface and turn with it
uniform float uPrint;       // pillow: how much of the pattern / artist is printed on the cloth
uniform mat3 uGroupRot;      // the ball's rotation (object -> world), for facet normals
uniform float uRoot;    // branching: root mandala
uniform sampler2D uRootTex; // R = arrival order, G = coverage, B = glowing channels
uniform float uGrow;        // root: how far the growth front has come, 0..1
uniform float uGrowFade;    // root: fades the old network before the next one starts
uniform float uSss;     // pure subsurface (marshmallow)
uniform float uCreature; // 0..1: the skin gives way to a modelled scene (scene/creatures)
uniform float uBubble;  // soap bubble film
uniform float uStars;   // Starfall
uniform mat3 uSkyRot;   // the slow turn of the sky
uniform float uFerroLook; // ferrofluid: black mirror
uniform float uInk;     // ink in water
uniform float uFrost;   // frost on a window
uniform sampler2D uFrostTex; // R = arrival order, G = coverage, B = brightness of the crystal
uniform vec4 uFrostTouch[4]; // xyz = where the glass was touched (object space), w = when (pattern clock), < 0 unused
uniform vec3 uSonic;
uniform float uSonicT;
uniform float uMatte;   // no gloss, film or mirror
uniform float uScale;   // breath scale of the whole orb
uniform vec2 uResolution;
uniform vec4 uPat;  // opcell, moire, cymatic, ganzfeld
uniform float uHaze;
uniform float uPrism; // Janssens: coloured light, projected beam, ribbed glass, dichroic streaks
uniform float uDisc;
uniform float uMono;
uniform float uStripes;
uniform float uResin; // Pashgian
uniform float uRetro; // Corse
uniform vec2 uPointer; // pointer on screen, -1..1, y up (Corse)
uniform float uBloom;  // weekly-streak reward: a bloom of light in the orb
uniform float uAperFlat;
uniform float uSoften;
uniform float uReduced;
uniform float uSession;
uniform float uBreath;

uniform float uRadius;
varying vec3 vDir;
varying vec3 vVDir;
varying vec3 vNv;
varying vec3 vWorld;
varying vec3 vN;

// Direction on the ball -> the pattern's disc. Each hemisphere carries the whole
// pattern; they mirror each other, so the two halves meet without a seam.
vec2 discMap(vec3 d){
  float th = acos(clamp(abs(d.z), 0.0, 1.0));
  float f = 0.85 * sin(th) + 0.15 * th / 1.5707963;
  return d.xy / max(length(d.xy), 1e-4) * f;
}
// A point on the view disc, on the near (+1) or far (-1) wall -> pattern disc.
vec2 surf(vec2 q, float side){
  float l2 = min(dot(q, q), 1.0);
  return discMap(normalize(vec3(q, side * sqrt(1.0 - l2)) * uViewRot));
}

float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// ---------- patterns ----------
vec3 voro(vec2 x, float period){
  vec2 n = floor(x); vec2 f = fract(x);
  float F1 = 8.0; float F2 = 8.0; float id = 0.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++){
    vec2 g = vec2(float(i), float(j));
    vec2 c = n + g; c.x = mod(c.x, period);
    vec2 h = hash22(c);
    vec2 o = 0.5 + 0.3 * sin(uTime * 0.35 + 6.2831853 * h);
    vec2 d = g + o - f;
    float dd = dot(d, d);
    if (dd < F1){ F2 = F1; F1 = dd; id = hash12(c + 3.7); }
    else if (dd < F2){ F2 = dd; }
  }
  return vec3(sqrt(F1), sqrt(F2), id);
}

// Curved cellular dome: log-polar Voronoi blobs that shrink into a spiral vortex.
vec3 opCell(vec2 p){
  float r = length(p) + 1e-4;
  float a = atan(p.y, p.x) / 6.2831853 + 0.5;
  float N = 9.0;
  float lr = log(r);
  vec2 s = vec2(a * N + lr * 1.4 + uTime * 0.02, lr * N / 6.2831853 - uTime * 0.045);
  vec3 v = voro(s, N);
  float gap = v.y - v.x;
  float blob = smoothstep(0.05, 0.16, gap) * (1.0 - smoothstep(0.40, 0.50, v.x));
  vec3 col = palette(v.z * 0.4 + a * 2.0 + uTime * 0.01);
  float shade = 0.72 + 0.4 * (1.0 - smoothstep(0.0, 0.45, v.x));
  vec3 deep = mix(uPal2, uPal3, 0.5) * 0.06;
  vec3 c = mix(deep, col * shade, blob);
  return c * smoothstep(0.02, 0.22, r);
}

// three.js stores video frames as linear RGBA8 and leaves decoding to the
// shader, so convert sRGB -> linear here (built-in materials do the same).
vec3 srgbToLinear(vec3 c){
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
// VideoTexture uploads with flipY = true, so uv.y already points up: +p.y is the
// top of the frame. (Negating y here turns the animation upside down.)
vec3 videoCol(vec2 p){
  vec2 uv = uVidCenter + p * uVidRadius * 0.98;
  return srgbToLinear(texture2D(uVideo, uv).rgb);
}

vec3 origin(vec2 p){
  vec3 c = opCell(p);
  if (uVideoOn > 0.001){
    // the animation keeps its motion and light, but its colours are graded onto the calm
    // palette (soft blue, lavender, orchid, rose): no lime or green cast
    vec3 v = videoCol(p);
    float l = lum(v);
    vec3 graded = palette(0.1 + sqrt(max(l, 0.0)) * 1.15 + 0.08 * (v.r - v.g)) * (l * 1.5 + 0.02);
    graded += vec3(0.012, 0.01, 0.03) * (1.0 - smoothstep(0.0, 0.12, l));   // the darks lean deep indigo
    c = mix(c, graded, uVideoOn * uVideoMix);
  }
  return c;
}

// Moiré, after the line-grating works in the references: two fine gratings
// laid over each other beat into broad colour bands (purple troughs, coral /
// teal crests), with slight per-channel offsets at the line edges.
// Three plates cross-fade on a slow cycle: wavy horizontals, a radial fan
// (two offset ring sets beating into hyperbolic bands) and concentric ovals.
// Safety: when lines get finer than ~2 px they fade to their average and only
// the smooth beat bands remain, so nothing shimmers or aliases; all drift is
// slow (tens of seconds) and contrast is capped.
vec3 moirePlate(float f1, float f2, float hue){
  // f1, f2: grating phases (1.0 = one line)
  float fw = max(fwidth(f1), fwidth(f2));
  float aa = 1.0 - smoothstep(0.22, 0.5, fw);
  float beat = 0.5 + 0.5 * cos(6.2831853 * (f1 - f2));
  // fine lines, each colour channel a touch out of register (iridescent edges)
  vec3 ph = vec3(0.0, 0.11, 0.22);
  vec3 l1 = 0.5 + 0.5 * cos(6.2831853 * (f1 + ph));
  vec3 l2 = 0.5 + 0.5 * cos(6.2831853 * (f2 - ph));
  vec3 lines = mix(vec3(0.25 + 0.5 * beat), l1 * l2 * 0.6 + 0.4 * beat * (l1 + l2) * 0.5, aa);
  // deep troughs in one palette colour, bright crests sliding toward the next
  vec3 trough = palette(hue - 0.4 + beat * 0.15) * 0.14;
  vec3 crest = palette(hue + beat * 0.35) * 1.1;
  vec3 v = clamp(lines * (0.3 + 1.0 * beat), 0.0, 1.0);
  vec3 c = mix(trough, crest, v * v * (3.0 - 2.0 * v));
  return mix(c, mix(trough, crest, 0.45), 0.06); // contrast cap
}

vec3 moire(vec2 p){
  float t = uTime * (1.0 - uReduced * 0.8);
  float F = 30.0; // lines per unit radius
  // slow plate cycle (~3 min per plate at normal pace)
  float cyc = t * 0.0055;
  vec3 w = max(vec3(0.0), cos(6.2831853 * (cyc - vec3(0.0, 1.0, 2.0) / 3.0)));
  w = w * w; w /= max(w.x + w.y + w.z, 1e-3);
  vec3 col = vec3(0.0);

  if (w.x > 0.01){ // wavy horizontal gratings
    float wave = 0.16 * sin(p.x * 2.3 + t * 0.045) + 0.05 * sin(p.x * 4.7 - p.y * 1.6 + t * 0.03);
    float f1 = (p.y + wave) * F;
    // the beat comes from the slightly finer second grating, so bands run with the lines
    float f2 = (p.y + wave * 1.06 + 0.02 * sin(p.x * 3.1 - t * 0.035)) * F * 1.07;
    col += w.x * moirePlate(f1, f2, 0.1 + 0.12 * sin(t * 0.01));
  }
  if (w.y > 0.01){ // radial fan: two ring sets with distant centres
    vec2 c1 = vec2(1.05, -0.25 + 0.08 * sin(t * 0.03));
    vec2 c2 = c1 + vec2(0.16 + 0.03 * sin(t * 0.021), 0.05);
    float f1 = length(p - c1) * F;
    float f2 = length(p - c2) * F;
    col += w.y * moirePlate(f1, f2, 0.85 + 0.12 * sin(t * 0.012));
  }
  if (w.z > 0.01){ // concentric ovals, gently warped
    vec2 q = p + 0.05 * vec2(sin(p.y * 3.0 + t * 0.04), cos(p.x * 2.6 - t * 0.035));
    float f1 = length(q * vec2(1.0, 1.3)) * F * 0.8;
    float f2 = length((q - vec2(0.06 * sin(t * 0.025), 0.04)) * vec2(1.0, 1.24)) * F * 0.84;
    col += w.z * moirePlate(f1, f2, 0.5 + 0.12 * sin(t * 0.009));
  }
  return col;
}

// Cymatic: quasi-crystal standing waves morphing into radial Chladni modes.
// Bright nodal lines are where sand would gather on a vibrating plate.
vec3 cymatic(vec2 p){
  float r = length(p);
  float a = atan(p.y, p.x);
  float s = 0.0;
  for (int i = 0; i < 6; i++){
    float ang = float(i) * 3.14159265 / 6.0;
    s += cos(dot(p, vec2(cos(ang), sin(ang))) * 15.0);
  }
  s /= 6.0;
  float radial = cos(r * 22.0 - uTime * 0.12) * cos(a * 6.0);
  float field = mix(s, radial, 0.5 + 0.5 * sin(uTime * 0.04));
  float w = max(fwidth(field) * 1.5, 0.02);
  float nodal = 1.0 - smoothstep(0.0, 0.08 + w, abs(field));
  vec3 bg = palette(0.6 + r * 0.3) * 0.12;
  vec3 line = palette(r * 0.8 + a / 3.14159265 + uTime * 0.01);
  return bg + line * nodal * 0.95 + palette(0.2) * 0.1 * (field * 0.5 + 0.5);
}

vec3 ganzField(vec2 p){
  float t = uTime * 0.015;
  float n = snoise(p * 0.55 + vec2(t, -t)) * 0.5 + 0.5;
  return palette(t * 2.0 + n * 0.25) * 0.85;
}

vec3 pattern(vec2 p){
  vec3 c = vec3(0.0);
  if (uPat.x > 0.002) c += uPat.x * origin(p);
  if (uPat.y > 0.002) c += uPat.y * moire(p);
  if (uPat.z > 0.002) c += uPat.z * cymatic(p);
  if (uPat.w > 0.002) c += uPat.w * ganzField(p);
  return c;
}

// ---------- artist overlays ----------
// s: coordinates on the turning surface; v: the view disc (for modes that always face you)
vec3 artist(vec3 col, vec2 s, vec2 v){
  vec2 p = v;
  float r = length(p);
#ifdef G_APERFLAT
  if (uAperFlat > 0.002){ // Turrell: a skyspace window ringed by ledges of hidden light (Aten Reign)
    // the window: a flat disc of sky, a little deeper at the top, its colour drifting slowly between
    // day blue and twilight violet over about two minutes (his skyspaces at dusk)
    float day = 0.5 + 0.5 * sin(uTime * 0.05);
    vec3 skyTop = mix(vec3(0.05, 0.20, 0.78), vec3(0.20, 0.12, 0.62), day);
    vec3 skyLow = mix(vec3(0.22, 0.46, 0.92), vec3(0.42, 0.34, 0.86), day);
    vec3 field = mix(skyLow, skyTop, smoothstep(-0.6, 0.6, p.y)) * 1.05;
    field *= 0.97 + 0.03 * (fbm(p * 0.9 + vec2(uTime * 0.004, 0.0)) * 0.5 + 0.5);
    float inside = 1.0 - smoothstep(0.6, 0.612, r);
    // around it: five concentric ledges; each lit along its inner lip by light hidden in the step,
    // fading into shade before the next. Blue near the window, violet, then magenta outward;
    // the whole sequence slides slowly so each ring changes colour in turn.
    float k = clamp((r - 0.612) / 0.388, 0.0, 1.0);
    float rings = 5.0;
    float idx = floor(k * rings), f = fract(k * rings);
    float u = idx / (rings - 1.0);
    float cyc = 0.5 + 0.5 * sin(uTime * 0.06 - u * 1.4);
    vec3 cBlue = vec3(0.30, 0.30, 1.00), cViolet = vec3(0.62, 0.26, 0.95), cMag = vec3(0.98, 0.32, 0.72), cLav = vec3(0.72, 0.62, 0.95);
    vec3 ring = mix(mix(cBlue, cViolet, u), mix(cViolet, cMag, u), cyc);
    ring = mix(ring, cLav, 0.25 * (1.0 - u)); // the lavender ceiling around the sky
    float aa = max(fwidth(k * rings), 1e-4);
    float lip = 0.1 + 0.9 * exp(-f * 4.5) * smoothstep(0.0, aa * 1.5, f);
    float shade = 1.0 - 0.45 * smoothstep(0.55, 1.0, f);
    vec3 orb = ring * lip * shade * 1.05 + ring * exp(-f * 14.0) * smoothstep(0.0, aa * 1.5, f) * 0.55;
    col = mix(col, mix(orb, field, inside), uAperFlat);
  }
#endif
#ifdef G_HAZE
  if (uHaze > 0.002){ // Janssens: diffusion toward haze colour, contrast drops
    float n = fbm(p * 1.4 + vec2(uTime * 0.02, -uTime * 0.013)) * 0.5 + 0.5;
    vec3 haze = mix(palette(0.15 + n * 0.5 + uTime * 0.008), vec3(0.85), 0.25);
    col = mix(col, mix(vec3(lum(col)), haze * 0.9, 0.7), uHaze * (0.45 + 0.35 * n));
  }
#endif
#ifdef G_PRISM
  if (uPrism > 0.002){ // Janssens: cast dichroic glass, and a pool of projected light
    vec2 p = s;
    float t = uTime;
    vec3 Nv = normalize(vNv);
    float NdV = clamp(Nv.z, 0.0, 1.0);
    // 1. cast glass: soft horizontal ripples, slightly wavy, with fine vertical streaks in the pour
    float wy = p.y * 15.0 + 0.45 * sin(p.x * 2.3 + t * 0.03) + 0.2 * snoise(vec2(p.x * 1.5, p.y * 2.5 + t * 0.01));
    float ripAA = 1.0 - smoothstep(0.3, 0.6, fwidth(wy) / 6.2831853);
    float rip = mix(0.5, 0.5 + 0.5 * sin(wy), ripAA);
    float streaks = snoise(vec2(p.x * 34.0, p.y * 1.6 + t * 0.004)) * 0.05;
    // 2. three glasses across the ball, as her leaning panes: amber, yellow-green, pale opal
    float z = p.x * 0.9 + 0.12 * sin(t * 0.011);
    vec3 amber = vec3(0.95, 0.42, 0.07), lime = vec3(0.74, 0.88, 0.16), opal = vec3(0.8, 0.88, 0.96);
    vec3 g = mix(amber, lime, smoothstep(-0.5, -0.12, z));
    g = mix(g, opal, smoothstep(0.12, 0.5, z));
    // dichroic: face on you see the glass's own colour, at an angle it slides to its opposite
    vec3 film = thinFilm(NdV, 380.0 + 170.0 * rip + 90.0 * p.y);
    g = mix(g, film * vec3(1.0, 0.85, 1.05), 0.25 + 0.5 * (1.0 - NdV));
    g *= 0.72 + 0.34 * rip + streaks;
    g += vec3(1.0, 0.97, 0.9) * pow(rip, 10.0) * 0.18 * ripAA; // light along the crests
    // 3. a projected pool of cyan light with a rainbow fringe, drifting slowly over the glass
    vec2 sc = vec2(-0.18 + 0.12 * sin(t * 0.011), 0.06 + 0.1 * cos(t * 0.009));
    float sd = length(v - sc) / 0.24;
    float core = 1.0 - smoothstep(0.7, 1.0, sd);
    float h = clamp((sd - 0.85) / 0.75, 0.0, 1.0);
    float hue = 0.62 * (1.0 - h); // blue at the core's edge, through green and yellow, to red outside
    vec3 spec = clamp(vec3(abs(hue * 6.0 - 3.0) - 1.0, 2.0 - abs(hue * 6.0 - 2.0), 2.0 - abs(hue * 6.0 - 4.0)), 0.0, 1.0);
    float ring = smoothstep(0.85, 0.97, sd) * (1.0 - smoothstep(1.2, 1.5, sd));
    // kept below 1.0 so the colours stay saturated instead of clipping and blooming to white
    vec3 j = g * 0.62;
    j = mix(j, vec3(0.04, 0.6, 0.95) + vec3(0.3) * exp(-sd * sd * 6.0), core * 0.88);
    j += spec * ring * 0.16;
    col = mix(col, j, uPrism * 0.9);
  }
#endif
#ifdef G_RETRO
  if (uRetro > 0.002){ // Corse: retroreflective microsphere skin, lit only where the pointer aims
    vec3 Nv = normalize(vNv);
    // The light sits at the pointer, next to the eye. Beads send light straight back,
    // so the skin lights where its normal faces that light: a band that follows the pointer.
    vec3 Lp = normalize(vec3(uPointer * 0.95, 1.0));
    vec2 dl = Nv.xy - Lp.xy;
    float band = exp(-dl.x * dl.x / 0.03) * (0.5 + 0.5 * exp(-dl.y * dl.y / 0.45));
    // her panels: vertical bead panels around the ball, white and black, split by dark rules
    float lon = atan(vDir.x, vDir.z) / 3.14159265; // -1..1 around the ball
    float px = lon * 4.0;
    float pid = floor(px);
    float edge = abs(fract(px) - 0.5);
    float ew = fwidth(px) + 1e-4;
    float inside = 1.0 - smoothstep(0.455 - ew, 0.455 + ew, edge);
    float white = step(0.5, fract(pid * 0.5));
    vec3 matte = mix(vec3(0.018), vec3(0.045), white);         // unlit: the paint reads dark
    vec3 glow = mix(vec3(0.26, 0.27, 0.3), uPal0 * 0.78, white); // lit: white glows, black turns silver

    // The light from her light boxes, without the box: a soft, diffuse glow behind the
    // bead skin in the same shades (yellow-green above, pale blue through the middle,
    // warm white below), brightest in the centre and fading out with no edge.
    float fy = clamp(p.y * 0.55 + 0.5 + 0.06 * sin(uTime * 0.02), 0.0, 1.0);
    vec3 lg = mix(vec3(1.0, 0.9, 0.72), vec3(0.8, 0.92, 1.0), smoothstep(0.12, 0.45, fy));
    lg = mix(lg, vec3(0.42, 0.7, 0.38), smoothstep(0.45, 0.7, fy));
    lg = mix(lg, vec3(0.86, 0.84, 0.3), smoothstep(0.7, 0.98, fy));
    // two soft vertical shadows, like light passing through frosted acrylic
    lg *= 1.0 - 0.1 * exp(-sq((abs(p.x) - 0.28) / 0.16));
    lg += 0.04 * fbm(p * 1.3 + uTime * 0.008);
    lg = max(mix(vec3(lum(lg)), lg, 1.55), 0.0);
    // a tall soft column of light, so the whole run of shades (top to bottom) shows
    float lightFall = exp(-(p.x * p.x * 4.5 + p.y * p.y * 1.3));
    vec3 box = lg * (0.01 + 0.5 * lightFall) * (0.94 + 0.06 * sin(uTime * 0.04));

    // where the beads are unlit you see through to the box; where the band falls they light up
    vec3 c = mix(matte * 0.6 + box, glow + box * 0.25, clamp(band * 1.15, 0.0, 1.0));
    c = mix(c * 0.45, c, inside);
    // an occasional thin red or blue rule inside a panel edge
    float acc = step(0.72, hash12(vec2(pid, 3.0)));
    vec3 accC = hash12(vec2(pid, 9.0)) > 0.5 ? uPal2 : uPal3;
    float line = smoothstep(0.37 - ew, 0.37 + ew, edge) * (1.0 - smoothstep(0.41 - ew, 0.41 + ew, edge));
    c = mix(c, accC * (0.35 + 0.9 * band), acc * line);
    // microspheres as tiny prisms: fine spectral sparkle, strongest at grazing angles
    float grazing = 1.0 - max(Nv.z, 0.0);
    float phase = dot(dl, vec2(1.6, 0.9));
    c += beadSparkle(p, 90.0, phase, 0.12) * smoothstep(0.2, 0.85, grazing) * (0.3 + 0.7 * band) * 0.8;
    col = mix(col, c, uRetro * 0.95);
  }
#endif
#ifdef G_STRIPES
  if (uStripes > 0.002){ // Cruz-Diez: a Physichromie, fine lamellae over blocks of colour
    vec2 p = s;
    float t = uTime;
    vec3 Nv = normalize(vNv);
    // where you stand: the lamellae's left faces show one colour plan, their right faces another,
    // so the colour shifts as the ball turns and as the pointer moves
    float view = clamp(Nv.x * 1.6 + uPointer.x * 0.45 + 0.15 * sin(t * 0.02), -1.0, 1.0);
    // two works side by side round the ball: blocks of blue, orange, teal and salmon, and green diamonds.
    // cA = the ground (what you see face on), cB and cC = the fins' two side faces
    vec2 u = p * 0.5 + 0.5;
    float work = mod(floor(u.x), 2.0);
    u = fract(u);
    vec3 cA, cB, cC;
    if (work < 0.5){
      vec3 blue = vec3(0.07, 0.2, 0.58), orange = vec3(0.98, 0.5, 0.1), teal = vec3(0.12, 0.62, 0.64);
      vec3 salmon = vec3(0.95, 0.42, 0.38), sky = vec3(0.35, 0.55, 0.95), ochre = vec3(0.98, 0.74, 0.22);
      cA = blue; cB = orange; cC = teal;
      #define RECT(x0, y0, x1, y1) (step(x0, u.x) * step(u.x, x1) * step(y0, u.y) * step(u.y, y1))
      float r1 = RECT(0.06, 0.53, 0.5, 0.92), r2 = RECT(0.1, 0.08, 0.52, 0.47), r3 = RECT(0.5, 0.42, 0.95, 0.88), r4 = RECT(0.56, 0.06, 0.92, 0.38);
      float r5 = RECT(0.2, 0.62, 0.38, 0.82), r6 = RECT(0.64, 0.52, 0.84, 0.76);
      cA = mix(cA, orange, r1); cA = mix(cA, salmon, r2); cA = mix(cA, teal, r3); cA = mix(cA, sky, r4); cA = mix(cA, ochre, r5); cA = mix(cA, blue, r6);
      cB = mix(cB, teal, r1); cB = mix(cB, ochre, r2); cB = mix(cB, salmon, r3); cB = mix(cB, orange, r4); cB = mix(cB, blue, r5); cB = mix(cB, orange, r6);
      cC = mix(cC, salmon, r1); cC = mix(cC, blue, r2); cC = mix(cC, orange, r3); cC = mix(cC, teal, r4); cC = mix(cC, teal, r5); cC = mix(cC, ochre, r6);
      #undef RECT
      // a dark band across the middle, as in the panel
      float band = step(0.485, u.y) * step(u.y, 0.525);
      cA = mix(cA, blue * 0.55, band); cB = mix(cB, blue * 0.55, band); cC = mix(cC, blue * 0.55, band);
    } else {
      // diamonds: rows of green peaks, each row a little lighter, moss to emerald
      float zig = abs(fract(u.x * 7.0) - 0.5) * 0.28;
      float row = floor((u.y + zig) * 5.0);
      float k = hash12(vec2(floor(u.x * 7.0), row));
      cA = mix(vec3(0.05, 0.42, 0.14), vec3(0.5, 0.74, 0.08), k) * (0.75 + 0.07 * row);
      cB = mix(vec3(0.02, 0.5, 0.42), vec3(0.95, 0.7, 0.12), fract(k + 0.37));
      cC = mix(vec3(0.1, 0.22, 0.6), vec3(0.85, 0.3, 0.3), fract(k + 0.71));
    }
    // the lamellae: thin vertical fins standing off the ground. Face on you see the ground and
    // each fin's thin white edge; turn, and one side face of every fin opens up in its own colour
    float lx = p.x * 70.0;
    float fx = fract(lx);
    float aa = 1.0 - smoothstep(0.3, 0.6, fwidth(lx));
    float fw = fwidth(lx) + 1e-3;
    float edge = smoothstep(0.0, fw, fx) * (1.0 - smoothstep(0.1, 0.1 + fw, fx));
    float open = abs(view) * 0.62; // how much of each period the side face covers
    float face = smoothstep(0.1, 0.1 + fw, fx) * (1.0 - smoothstep(0.1 + open, 0.1 + open + fw, fx));
    vec3 side = view > 0.0 ? cB : cC;
    vec3 sharp = mix(mix(cA, side, face), vec3(0.86, 0.85, 0.8), edge * 0.5);
    // too fine to resolve: the eye mixes them, as it does in front of the real work
    vec3 avg = mix(cA, side, open) * 0.94 + 0.04;
    vec3 c = mix(avg, sharp, aa);
    col = mix(col, c * 0.74, uStripes);
  }
#endif
#ifdef G_DISC
  if (uDisc > 0.002){ // Eliasson: a geodesic sphere of steel struts and dichroic glass, a lamp inside
    vec3 d = normalize(vDir);
    vec3 Nv = normalize(vNv);
    float NdV = clamp(Nv.z, 0.0, 1.0);
    // the lamp: light pouring out from the middle, blue where it passes the far glass
    float lamp = exp(-r * r * 2.6);
    vec3 c = mix(vec3(0.015, 0.02, 0.05), vec3(0.18, 0.34, 0.85), lamp) + vec3(0.95, 0.97, 1.0) * exp(-r * r * 16.0) * 0.55;
    // a second, smaller sphere nested inside, turning slowly the other way; seen through the first
    float ia = uTime * 0.02;
    vec3 di = d;
    di.xz = mat2(cos(ia), -sin(ia), sin(ia), cos(ia)) * di.xz;
    di.yz = mat2(0.8, -0.6, 0.6, 0.8) * di.yz;
    vec4 I = geoLattice(di, 3.0, 0.025, 0.0);
    float iGlass = step(0.4, I.y);
    c = mix(c, c * 0.35 + geoGlass(I.y, I.z, NdV) * (0.15 + 0.75 * lamp), iGlass * 0.7);
    c = mix(c, c * 0.25, I.x * 0.75);
    // the outer sphere: most cells glazed, some open to the light inside
    vec4 O = geoLattice(d, 5.0, 0.028, 0.0);
    float oGlass = step(0.3, O.y);
    vec3 pane = geoGlass(O.y, O.z, NdV) * (0.28 + 0.95 * lamp);
    c = mix(c, c * 0.3 + pane, oGlass * 0.82);
    // the struts: steel, dark against the lamp, catching silver light toward the edge
    vec3 steel = mix(vec3(0.03, 0.035, 0.05), vec3(0.62, 0.66, 0.74), 0.1 + 0.6 * pow(1.0 - NdV, 2.0));
    c = mix(c, steel, O.x);
    col = mix(col, c * 0.85, uDisc * 0.95);
  }
#endif
  return col;
}

// Studio environment for reflections: dark surround, a horizon band and two softboxes.
vec3 env(vec3 R){
  float up = R.y;
  vec3 c = mix(vec3(0.012, 0.011, 0.02), vec3(0.09, 0.09, 0.12), smoothstep(-0.2, 1.0, up));
  float horizon = exp(-sq((up - 0.08) / 0.12));
  c += palette(atan(R.z, R.x) / 3.14159265 + uTime * 0.01) * 0.35 * horizon;
  vec3 L1 = normalize(vec3(-0.5, 0.85, 0.25));
  vec3 L2 = normalize(vec3(0.7, 0.55, -0.4));
  c += mix(vec3(1.0), uLightColor, 0.5) * 1.5 * smoothstep(0.94, 0.985, dot(R, L1));
  c += mix(uPal1, uPal3, 0.5) * 0.7 * smoothstep(0.92, 0.98, dot(R, L2));
  return c;
}

// What the lens bends: the Op-Art pattern on the far wall. The video alone is
// dark in large areas, so the high-contrast cellular dome is fed in with it.
vec3 refrSource(vec2 q){
  vec2 s = surf(q, -1.0);
  vec3 c = pattern(s);
  if (uPat.x > 0.002) c += uPat.x * opCell(s) * 0.7;
  return artist(c, s, q);
}


#ifdef G_INK
uniform sampler2D uInkTex; // the simulated ink (R = how much), uv across the orb
#endif
#ifdef G_BUBBLE
uniform vec4 uOilTouch[4]; // xyz = where the film was touched (object space), w = when (uTime), < 0 unused
uniform vec4 uBubbleTouch; // xyz = where the film was touched (object space), w = how far the bands have been swirled there
// Soap film thickness in nm at a point of the bubble. The film is always moving: two levels of
// slowly flowing warp, thin film rising in plumes, gravity draining it (thin on top, thick and
// richly coloured below), and now and then a dark spot too thin to colour. A touch swirls the
// bands round the touch point; the swirl unwinds slowly.
float bubbleThick(vec3 d){
  vec3 bt = normalize(uBubbleTouch.xyz + vec3(0.0, 0.0, 1e-4));
  float ang = uBubbleTouch.w * exp(-(1.0 - dot(d, bt)) / 0.1);
  float ca = cos(ang), sa = sin(ang);
  d = d * ca + cross(bt, d) * sa + bt * dot(bt, d) * (1.0 - ca);
  float tb = uTime * 0.05;
  vec2 bq = vec2(d.x + d.z * 0.55, d.y);
  vec2 w1 = vec2(snoise(bq * 0.9 + vec2(1.7, -tb)), snoise(bq * 0.9 + vec2(8.3, tb * 0.8)));
  vec2 wq = bq + 0.45 * w1;
  vec2 w2 = vec2(snoise(wq * 2.0 + vec2(tb * 1.3, 3.0)), snoise(wq * 2.0 + vec2(5.0, -tb * 1.1)));
  wq += 0.18 * w2;
  float swirl = snoise(wq * 1.3 + vec2(0.0, -tb * 1.6));
  float drain = smoothstep(-1.0, 1.0, -d.y);                        // 0 at the top .. 1 at the bottom
  float thick = 110.0 + 820.0 * drain * drain + 260.0 * swirl * (0.35 + 0.65 * drain);
  float spots = smoothstep(0.5, 0.85, snoise(wq * 2.6 + vec2(tb * 0.7, 11.0))) * smoothstep(-0.1, 0.6, d.y);
  return max(mix(thick, 12.0, spots), 0.0);
}
// a soap film in air: a half-wave phase shift at one face, so the thinnest film is black
vec3 filmColor(float thick, float cosI){
  float nf = 1.33, cT = sqrt(max(1.0 - (1.0 - cosI * cosI) / (nf * nf), 0.0));
  vec3 fc = 0.5 - 0.5 * cos(6.2831853 * 2.0 * nf * thick * cT / vec3(650.0, 532.0, 450.0));
  return pow(fc, vec3(1.6));
}
// what the film reflects: a soft room, a broad window high on the left, a smaller one on the right
float bubbleEnv(vec3 R){
  float w1 = smoothstep(0.5, 0.92, dot(R, normalize(vec3(-0.55, 0.6, 0.6))));
  float w2 = smoothstep(0.72, 0.96, dot(R, normalize(vec3(0.7, 0.25, 0.5))));
  return 0.16 + 0.1 * R.y + 1.1 * w1 + 0.5 * w2;
}
#endif

void main(){
  // Front projection: the ball seen head-on is the video disc. Orthographic
  // mapping of the view-space direction, rescaled so the silhouette is r = 1
  // under perspective (the visible rim sits at view z = R / distance).
  float Rw = uRadius * uScale;
  vec3 vd = normalize(vVDir);
  float k = Rw / max(length(cameraPosition), Rw * 1.5);
  vec2 p = vd.xy / sqrt(1.0 - k * k);
  float pl = length(p);
  if (pl > 1.0) p /= pl;
  float r = length(p);

#ifdef ORB_BACK
  // Far wall seen through a clear shell: the same content, inverted like a ball
  // lens and dimmed.
  vec2 q = -p * 0.82;
  vec2 qs = surf(q, -1.0);
  vec3 bc = artist(pattern(qs), qs, q) * 0.2;
  bc *= mix(vec3(1.0), uLightColor, 0.18) * uLightInt + uAmbient; // a touch of warmth only: strong orange would muddy blues into olive
  float backA = (1.0 - uSoften * smoothstep(0.45, 1.0, r) * 0.95) * (1.0 - uCreature);
#ifdef G_BUBBLE
  if (uBubble > 0.002){
    // the far side of the film, seen through the near one: the same flowing film, fainter
    vec3 dB = normalize(vDir);
    vec3 fB = filmColor(bubbleThick(dB), 0.6 + 0.4 * (1.0 - r * r));
    fB = mix(vec3(lum(fB)), fB, 0.7) * (0.02 + 0.98 * pow(r, 4.0)) * 0.3;   // like the front: almost clear but toward the rim
    float aB = clamp(lum(fB) * 1.5, 0.005, 0.2);
    bc = mix(bc, fB / aB, uBubble);
    backA = mix(backA, aB, uBubble);
  }
#endif
  backA *= 1.0 - uStars;
  gl_FragColor = vec4(max(bc, 0.0), backA);
  return;
#endif

  // how far the displaced normal leans away from the plain sphere (view space)
  vec2 dN = normalize(vNv).xy - vd.xy;
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(uLightDir);
  vec3 H = normalize(L + V);
  float NdL = clamp(dot(N, L), 0.0, 1.0);
  float NdH = clamp(dot(N, H), 0.0, 1.0);
  // clamped on both sides: a flat face turned straight at you (Turrell's window) rounds
  // to slightly over 1, and pow(1.0 - NdV, 3.5) of that is NaN, which the bloom blurs
  // into flashing white squares on phones
  float NdV = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - NdV, 5.0);
  vec3 refl = reflect(-V, N);
  vec2 suv = gl_FragCoord.xy / uResolution;

  // Path length of the view ray through the ball, 0 at the rim, 1 through the
  // centre. The fragment sits on the entry point, so the chord is -2 * dot(P, D).
  vec3 rd = normalize(vWorld - cameraPosition);
  float T = clamp(-dot(vWorld, rd) / Rw, 0.0, 1.0);

  vec2 sp = discMap(normalize(vDir));
  vec3 base = artist(pattern(sp), sp, p);
  // light the orb makes itself; added after lighting, so it is never shaded or tinted
  vec3 emission = vec3(0.0);

  // ---- generator 1: refraction ----
  // Clear shells (dust, fog, powder) show a faint skin; the interior is drawn
  // behind them and shows through the alpha.
  vec3 through = base * 0.12;
#ifdef G_REFRACT
  if (uRefract > 0.002){
    // ball lens: the far wall is seen inverted, pulled toward the rim, split by wavelength
    vec2 off = (-p * 0.16 * r * r + dN * 0.6) * uRefract;
    vec2 q = -(p * 0.85) + off;
    vec3 wall;
    wall.r = refrSource(q * 0.97).r;
    wall.g = refrSource(q).g;
    wall.b = refrSource(q * 1.03).b;
    // the bright field behind the orb, bent by the same lens
    vec2 so = (-p * 0.55 * T + dN * 0.5) * uOrbR * vec2(1.0 / uAspect, 1.0) * uRefract;
    vec3 behind = fieldColor(clamp(suv + so, 0.0, 1.0));
    vec3 refr = wall * 0.75 + behind * (0.55 + 0.45 * (1.0 - T));
    through = mix(through, refr, clamp(uRefract * 1.5, 0.0, 1.0));
  }
#endif
  vec3 body = mix(through, base * (0.94 + 0.1 * NdL), uOrigin);

  // ---- generator 1: Beer-Lambert absorption ----
  // Colour lives inside the glass: transmittance = exp(-sigma * path). Dense
  // where the body is thick (centre), pale at the thin edges.
#ifdef G_ABSORB
  if (uAbsorb > 0.002){
    vec3 tint = palette(0.35 + 0.35 * vDir.y + 0.25 * vDir.x + uTime * 0.006);
    tint = tint / max(max(tint.r, max(tint.g, tint.b)), 1e-3); // hue only; brightness comes from the path
    vec3 sigma = -log(clamp(tint, 0.03, 1.0)) * 1.6;
    // Corse's skin is opaque bead paint, not glass: no body colour there
    vec3 trans = exp(-sigma * uAbsorb * (1.0 - uRetro) * T * 2.0);
    // light scattered inside keeps thick parts deep and coloured instead of black
    vec3 inscatter = tint * (1.0 - trans) * (0.22 + 0.18 * uSoft);
    body = body * trans + inscatter * (0.6 + 0.4 * uLightInt) * (1.0 - uRetro);
  }
#endif

  // ---- generator 6: soft body / subsurface ----
#ifdef G_SOFT
  if (uSoft > 0.002){
    float wrap = (dot(N, L) + 0.7) / 1.7;
    // gel: the pattern is sunk inside and softened; light pools on the side away from the lamp
    float pool = exp(-sq(length(p - normalize(-L.xy + 1e-3) * 0.5) / 0.55));
    vec3 gel = palette(0.25 + 0.3 * vDir.y + 0.15 * vDir.x + uTime * 0.006);
    // a refracting gel stays clear: the colour is mostly left to the absorption
    body = mix(body, gel * (0.4 + 0.5 * T), 0.42 * (1.0 - 0.75 * uRefract));
    body += gel * pool * 0.32;
    vec3 sss = body * 1.06 * (0.55 + 0.5 * wrap) + mix(body, vec3(1.0), 0.35) * 0.3 * sq(1.0 - NdV)
             + mix(uLightColor, vec3(1.0), 0.6) * (0.16 * pow(NdH, 18.0) + 0.25 * pow(NdH, 140.0));
    sss = mix(vec3(lum(sss)), sss, 1.15);
    // clear gel: a wet, crisp highlight and a bright inner edge where light runs round inside
    sss += uRefract * (vec3(1.0) * 0.9 * pow(NdH, 520.0) + gel * 0.22 * smoothstep(0.55, 0.95, r) * (1.0 - smoothstep(0.95, 1.0, r)));
    body = mix(body, sss, uSoft);
  }
#endif

  // ---- generator 1: caustics (water) ----
#ifdef G_CAUSTIC
  if (uCaustic > 0.002){
    float n1 = snoise(p * 4.0 + vec2(uTime * 0.10, uTime * 0.07));
    float n2 = snoise(p * 4.6 - vec2(uTime * 0.08, -uTime * 0.11) + 3.1);
    float caus = pow(1.0 - abs(n1 + n2) * 0.5, 6.0) * 0.5;
    body = mix(body, body * vec3(0.86, 0.96, 1.04), uCaustic) + caus * 0.22 * uLightColor * uCaustic;
  }
#endif

  // ---- Root: the root network, violet and blue, breathing and melting ----
  // The same growth (the texture stores WHEN each twig was reached), seen as on a mushroom
  // trip: the ground breathes in slow waves, the space swirls and wobbles, colour travels
  // outward in rings, and the channels glow cyan.
#ifdef G_ROOT
  if (uRoot > 0.002){
    vec3 d = normalize(vDir);
    vec2 rq = discMap(d);
    if (d.z < 0.0) rq = mat2(0.36, -0.93, 0.93, 0.36) * rq; // the far side is turned, so it isn't a mirror
    float rl0 = length(rq);
    // breathing and melting: a slow swirl at the centre, waves of swelling running outward
    float sw = 0.35 * sin(uTime * 0.07) * exp(-rl0 * 2.2);
    rq = mat2(cos(sw), -sin(sw), sin(sw), cos(sw)) * rq;
    rq *= 1.0 + 0.035 * sin(uTime * 0.45 - rl0 * 7.0);
    rq += 0.03 * vec2(snoise(rq * 2.2 + vec2(uTime * 0.08, 0.0)), snoise(rq * 2.2 + vec2(5.0, -uTime * 0.07)));
    float rl = length(rq);
    vec2 ruv = rq * 0.47 + 0.5;
    ruv += 0.0024 * vec2(snoise(rq * 30.0), snoise(rq * 30.0 + 7.3)) + 0.0016 * vec2(snoise(rq * 80.0), snoise(rq * 80.0 + 3.1));
    float chan = texture2D(uRootTex, mix(rq * 0.47 + 0.5, ruv, 0.35), 0.5).b;
    vec4 rt = texture2D(uRootTex, ruv);
    vec4 rb = texture2D(uRootTex, ruv, 3.0);
    vec4 rw = texture2D(uRootTex, ruv, 5.0);
    float ord = rt.r / max(rt.g, 0.02);
    float ordB = rb.r / max(rb.g, 0.02);
    float ordW = rw.r / max(rw.g, 0.02);
    float lead = uGrow * 1.14;
    float front = 1.0 - smoothstep(lead - 0.07, lead, ord);
    float seen = front * smoothstep(0.25, 0.85, rt.g) * uGrowFade;
    float seenB = (1.0 - smoothstep(lead - 0.12, lead, ordB)) * rb.g * uGrowFade;
    float seenW = (1.0 - smoothstep(lead - 0.18, lead, ordW)) * rw.g * uGrowFade;
    float young = smoothstep(lead - 0.26, lead - 0.01, ord);
    // the ground: pink-violet at the heart, violet, then deep blue outward; rings of colour travel out
    float ring = 0.5 + 0.5 * sin(rl * 9.0 - uTime * 0.5 + 1.6 * snoise(rq * 1.4 + uTime * 0.04));
    vec3 pink = vec3(0.62, 0.2, 0.78), violet = vec3(0.46, 0.14, 0.86), blue = vec3(0.07, 0.16, 0.8);   // no hot pale heart: the centre stays as deep as the rest
    vec3 ground = mix(pink, violet, smoothstep(0.0, 0.55, rl + 0.15 * sin(uTime * 0.13)));
    ground = mix(ground, blue, smoothstep(0.45, 1.05, rl + 0.15 * sin(uTime * 0.09 + 1.0)));
    ground = mix(ground, mix(ground, vec3(0.25, 0.55, 1.0), 0.45), ring * 0.45);
    ground *= 0.82 + 0.28 * ring;
    ground *= 0.96 + 0.05 * snoise(rq * 60.0);
    ground = mix(ground, vec3(0.3, 0.1, 0.75), clamp(seenW * 1.2, 0.0, 0.7));
    ground = mix(ground, vec3(0.12, 0.03, 0.4), clamp(seenB * 1.1 - 0.15, 0.0, 0.55));
    // the fans: violet at the young tips, deep indigo where old
    float tone = snoise(rq * 3.0) * 0.5 + snoise(rq * 9.0) * 0.25;
    vec3 tip = vec3(0.32, 0.08, 0.6), deep = vec3(0.03, 0.008, 0.09);
    float age = (1.0 - young) * smoothstep(0.25, 0.7, seenB + 0.12 * tone);
    vec3 fan = mix(tip, deep, age * (0.86 + 0.14 * tone));
    fan = mix(fan, tip, smoothstep(0.95, 0.4, rt.g) * 0.6);
    vec3 rc = mix(ground, fan, seen * (0.97 - 0.2 * young));
    // channels: cyan-white light running out along the trunks, banded violet and magenta
    float heat = chan * front * uGrowFade + 0.22 * chan * snoise(rq * 12.0 + vec2(uTime * 0.05, 0.0));
    float flow = 0.8 + 0.2 * sin(ord * 30.0 - uTime * 0.9);
    float bank = smoothstep(0.08, 0.2, heat);
    vec3 melt = mix(vec3(0.35, 0.08, 0.75), vec3(0.95, 0.35, 0.95), 0.5 + 0.5 * sin(heat * 21.0 - uTime * 0.4 + snoise(rq * 8.0) * 1.2));
    melt = mix(melt, vec3(0.42, 0.62, 1.0), smoothstep(0.56, 0.82, heat) * flow * 0.6);
    rc = mix(rc, melt, bank);
    rc += vec3(0.4, 0.5, 1.0) * rb.b * seenB * 0.25;
    float wrapR = (dot(N, L) + 0.9) / 1.9;
    rc *= 0.58 + 0.55 * wrapR;
    emission += ground * (1.0 - seen) * 0.1 * smoothstep(0.0, 0.5, rl) * uRoot;   // its glow, kept off the centre
    rc += vec3(0.55, 0.3, 1.0) * pow(1.0 - NdV, 2.5) * 0.3;
    body = mix(body, rc, uRoot);
  }
#endif

  // ---- soap bubble: interference colours in a film that swirls and drains ----
  // After soap bubbles on black: the colour is reflection, so it lives where the film
  // catches light; the film thins toward the top (gold, then black) and is thickest below.
  float bubbleA = 1.0; // the film's own coverage (alpha), used by its weight below
#ifdef G_BUBBLE
  if (uBubble > 0.002){
    // a real soap film is almost nothing: no body, no refraction. What you see is light
    // reflected by its two faces, coloured by interference, so it shows mostly toward the rim
    // and where it mirrors the windows; elsewhere it is clear.
    vec3 fc = filmColor(bubbleThick(normalize(vDir)), NdV);
    fc = mix(vec3(lum(fc)), fc, 0.4) * 0.6;                             // at rest: a light, nearly colourless film
    // a touch spreads a rainbow sheen out from the finger, like oil on a wet street after rain:
    // magenta, gold, green and blue bands curling in spiral tendrils, then thinning to clear
    // over three or four seconds; touches close together marble into each other
    vec3 dd0 = normalize(vDir);
    vec3 oil = vec3(0.0); float oilA = 0.0;
    for (int i = 0; i < 4; i++){
      vec4 ot = uOilTouch[i];
      if (ot.w < 0.0) continue;
      float age = uTime - ot.w;
      if (age > 4.5) continue;
      vec3 Tt = normalize(ot.xyz);
      if (dot(dd0, Tt) < 0.3) continue;
      vec3 e1 = normalize(cross(Tt, vec3(0.0, 1.0, 0.001))), e2 = cross(Tt, e1);
      vec2 lq = vec2(dot(dd0, e1), dot(dd0, e2));
      float lr = length(lq), la = atan(lq.y, lq.x);
      float R = 0.42 * (1.0 - exp(-age / 0.8));
      float tend = snoise(vec2(la * 1.6 + lr * 9.0 - age * 0.6 + ot.w * 3.0, lr * 4.0 - age * 0.3));
      float edge = R * (0.8 + 0.25 * tend);
      float m = smoothstep(edge, edge * 0.5, lr) * (1.0 - smoothstep(2.0, 4.0, age)) * smoothstep(0.0, 0.15, age);
      float th = (520.0 + 240.0 * tend) * (1.0 - 0.65 * lr / max(R, 1e-3)) * (1.0 - 0.12 * age) + 140.0;
      vec3 oc = thinFilm(NdV, th);
      oc = oc * oc * 1.35;
      oil += oc * m;
      oilA = max(oilA, m);
    }
    float fr = 0.012 + 0.988 * pow(1.0 - NdV, 3.5);
    vec3 bub = fc * fr * (0.3 + bubbleEnv(refl)) * 0.9;
    bub += oil * (0.3 + 0.5 * fr + 0.3 * bubbleEnv(refl)) * 0.55;          // the sheen floats on the film
    // the windows themselves: bright, barely tinted by the film
    bub += mix(vec3(1.0), fc * 1.8, 0.3) * (1.3 * pow(NdH, 900.0) + 0.35 * smoothstep(0.955, 0.975, dot(refl, normalize(vec3(-0.55, 0.6, 0.6)))));
    bubbleA = clamp(lum(bub) * 1.5 + 0.015, 0.015, 0.95);
    // stored un-premultiplied: blended over the background this adds the film's light on top
    body = mix(body, bub / bubbleA, uBubble);
  }
#endif



  // ---- Starfall: a deep-blue glass ball holding the night sky ----
#ifdef G_STARS
  if (uStars > 0.002){
    vec3 sd = uSkyRot * normalize(vDir);
    // after a clear winter night photograph: near-black navy above, a faint violet glow low down
    vec3 skyC = mix(vec3(0.022, 0.012, 0.04), vec3(0.0025, 0.003, 0.011), smoothstep(-0.9, 0.5, p.y));
    // the Milky Way: only a breath of cool haze across the ball
    vec3 bandN = normalize(vec3(0.45, 0.75, 0.48));
    float bd = dot(sd, bandN);
    vec2 bq = vec2(dot(sd, normalize(cross(bandN, vec3(0.0, 0.0, 1.0)))), bd) * 3.0;
    float band = exp(-bd * bd / 0.05) * (0.5 + 0.5 * fbm2(bq * 1.3));
    skyC += vec3(0.16, 0.16, 0.3) * band * 0.08;
    // stars: thousands of pinpoints, most tiny and blue-white, a few brighter, a rare warm one
    float starL = 0.0; vec3 starC = vec3(0.0);
    for (int k = 0; k < 3; k++){
      float K = k == 0 ? 72.0 : k == 1 ? 30.0 : 12.0;
      vec3 g = sd * K;
      vec3 cell = floor(g);
      float h = hash12(cell.xy + cell.z * 17.31 + float(k) * 5.0);
      vec3 jit = vec3(hash22(cell.xy + cell.z * 3.7 + float(k)), hash12(cell.yz + 2.0 + float(k))) * 0.7 + 0.15;
      vec3 spos = normalize((cell + jit) / K);
      float ang = acos(clamp(dot(sd, spos), -1.0, 1.0));
      float bright = 0.35 + 0.65 * fract(h * 41.0);
      float has = step(k == 0 ? 0.74 : k == 1 ? 0.84 : 0.94, h);
      float sz = (k == 0 ? 0.0024 : k == 1 ? 0.003 : 0.004) * (0.7 + 0.5 * bright);
      // twinkle: slow and subtle, every star on its own timing
      float tw = 0.75 + 0.25 * sin(uTime * (0.35 + fract(h * 13.0) * 0.9) + h * 80.0);
      float core = exp(-ang * ang / (sz * sz));
      float glow = k == 2 ? 0.12 * exp(-ang * ang / (sz * sz * 9.0)) : 0.0;  // the bright few bloom a little
      float s = has * (core + glow) * bright * tw * (k == 0 ? 0.55 : k == 1 ? 1.0 : 2.0);
      starL += s;
      float tc = fract(h * 7.0);
      vec3 tint = tc < 0.68 ? vec3(0.74, 0.84, 1.0) : tc < 0.93 ? vec3(1.0, 0.98, 0.96) : vec3(1.0, 0.72, 0.45);
      starC += tint * s;
    }
    // the ground: a smooth, gently rolling snowfield along the bottom of the ball, faintly lit by
    // the stars: cool blue-white on the rises, soft darker blue in the hollows, and fine glitter
    // that glints here and there, slowly, a little denser toward the front
    vec2 mq = p + dN * 0.2;
    float horizon = -0.4 + 0.045 * sin(mq.x * 1.3 + 0.8) + 0.03 * fbm2(vec2(mq.x * 0.9, 4.0));
    float aaM = fwidth(mq.y) * 1.5 + 1e-3;
    float land = smoothstep(horizon + aaM, horizon - aaM, mq.y);
    float sky = 1.0 - land;
    // the field in perspective: depth grows toward the horizon
    float below = max(horizon - mq.y, 1e-3);
    vec2 fq = vec2(mq.x / (below + 0.08), 1.0 / (below + 0.08));
    float rolls = fbm2(fq * vec2(0.22, 0.09)) * 0.7 + 0.3 * fbm2(fq * vec2(0.5, 0.2) + 3.0);
    // light from the sky above: rises facing up are lit, the hollows are in soft shade
    float slope = fbm2(fq * vec2(0.22, 0.09) + vec2(0.04, 0.0)) - fbm2(fq * vec2(0.22, 0.09) - vec2(0.04, 0.0));
    float shade = clamp(0.55 + 0.45 * rolls + 1.6 * slope, 0.0, 1.0);
    vec3 snowC = mix(vec3(0.014, 0.022, 0.05), vec3(0.085, 0.105, 0.155), shade);
    snowC = mix(snowC, skyC * 1.5 + vec3(0.012, 0.014, 0.024), smoothstep(0.25, 0.0, below));   // the far field fades into the sky's glow
    // glitter: tiny sparkles on the snow, each glinting briefly at its own random moment
    vec2 gq = vec2(mq.x * 90.0, mq.y * 140.0);
    vec2 gc = floor(gq);
    float gh = hash12(gc + 13.0);
    float dense = mix(0.996, 0.985, smoothstep(0.0, 0.6, below));
    float glint = step(dense, gh) * pow(max(sin(uTime * (0.25 + 0.5 * fract(gh * 31.0)) + gh * 120.0), 0.0), 50.0);
    glint *= exp(-dot(fract(gq) - 0.5, fract(gq) - 0.5) * 12.0);
    // a falling star passes: the whole field catches a very faint glint of it
    float pr = uMeteor.w;
    vec2 headM = uMeteor.xy + vec2(cos(uMeteor.z), sin(uMeteor.z)) * uMeteorB.x * pr;
    float pass = uMeteorB.z * uMeteorB.y * smoothstep(0.0, 0.15, pr) * (1.0 - smoothstep(0.5, 1.0, pr)) * exp(-sq(mq.x - headM.x) / 0.25);
    snowC += vec3(0.05, 0.06, 0.08) * pass * shade;
    float halo = exp(-max(mq.y - horizon, 0.0) / 0.12) * sky;
    vec3 sc = mix(skyC + vec3(0.012, 0.012, 0.03) * halo, snowC, land) + starC * sky;
    sc += vec3(0.8, 0.88, 1.0) * glint * land * 0.9;
    float met = meteor(p) * sky;
    sc += vec3(0.95, 0.97, 1.0) * met;
    // the glass: a cool rim and a crisp window reflection
    sc += vec3(0.2, 0.24, 0.5) * pow(1.0 - NdV, 3.0) * 0.25;
    sc += env(refl) * 0.3 * fres * fres + vec3(1.0) * 0.15 * pow(NdH, 2000.0);   // glass, only at the rim and one pin of light
    emission += (starC * sky + vec3(0.95, 0.97, 1.0) * met + vec3(0.8, 0.88, 1.0) * glint * land) * 0.6 * uStars;
    body = mix(body, sc, uStars);
  }
#endif

  // ---- ferrofluid: deep glossy black, a mirror like wet liquid metal ----
  // It shows the studio in its surface: sharp, bright highlights running along the spike ridges.
#ifdef G_FERRO
  if (uFerroLook > 0.002){
    vec3 E = env(refl);
    float fr = 0.08 + 0.92 * pow(1.0 - NdV, 4.0);
    vec3 fc = vec3(0.003, 0.003, 0.004) + mix(vec3(lum(E)), E, 0.35) * fr * 1.1;
    // specular anti-aliasing: where the normal turns fast across a pixel (spike tips, ridges, small
    // screens) the highlight widens and dims to match, so it glides instead of sparkling on facets
    float nVar = dot(fwidth(N), fwidth(N));
    float shin = 260.0 / (1.0 + 260.0 * nVar * 2.0);
    fc += mix(vec3(1.0), uLightColor, 0.3) * (2.2 * (shin + 2.0) / 262.0 * pow(NdH, shin) + 0.08 * pow(NdH, 30.0));
    body = mix(body, fc, uFerroLook);
  }
#endif


  // ---- frost on a window: ice ferns spreading over sunlit glass ----
#ifdef G_FROST
  if (uFrost > 0.002){
    vec3 d = normalize(vDir);
    vec2 fq = discMap(d);
    if (d.z < 0.0) fq = mat2(0.36, -0.93, 0.93, 0.36) * fq;
    vec2 fuv = fq * 0.47 + 0.5;
    vec4 ft = texture2D(uFrostTex, fuv);
    vec4 fb = texture2D(uFrostTex, fuv, 3.0);
    float ord = ft.r / max(ft.g, 0.02);
    float lead = uGrow * 1.1;
    float seen = (1.0 - smoothstep(lead - 0.04, lead, ord)) * ft.g * uGrowFade;
    float seenB = (1.0 - smoothstep(lead - 0.1, lead, fb.r / max(fb.g, 0.02))) * fb.g * uGrowFade;
    // the glass: cool blue, the morning sun glowing through low on one side
    vec2 sunP = vec2(-0.12, -0.05) + 0.05 * vec2(sin(uTime * 0.02), cos(uTime * 0.017));
    float sd = length(fq - sunP);
    vec3 glass = mix(vec3(0.05, 0.1, 0.2), vec3(0.28, 0.4, 0.58), smoothstep(1.2, 0.0, length(fq - vec2(0.35, 0.5))));
    glass = mix(glass, vec3(0.72, 0.74, 0.76), 0.45 * smoothstep(0.7, 0.05, sd));
    vec3 sun = vec3(1.0, 0.86, 0.64) * (exp(-sd * sd * 60.0) * 0.55 + exp(-sd * sd * 6.0) * 0.2);
    glass += sun;
    glass *= 0.95 + 0.06 * snoise(fq * 140.0);                          // a fine film of rime
    glass = mix(glass, glass * 1.1 + vec3(0.03, 0.05, 0.07), clamp(seenB * 0.6, 0.0, 0.35)); // haze around the ferns
    // the crystals: white-blue, edges catching the sun, darker toward the deep cold
    float bright = ft.b / max(ft.g, 0.02);
    // touching the glass: frost spreads out from the finger over a few seconds, then slowly fades
    for (int i = 0; i < 4; i++){
      vec4 tt = uFrostTouch[i];
      if (tt.w < 0.0) continue;
      float age = uTime - tt.w;
      vec3 td = normalize(tt.xyz);
      if (dot(td, d) < 0.2) continue;
      vec2 tq = discMap(td);
      if (td.z < 0.0) tq = mat2(0.36, -0.93, 0.93, 0.36) * tq;
      vec2 rel = fq - tq;
      float an = tt.w * 2.7;
      // borrow a dense patch of the frost (the outer ring of the pattern), turned at random
      vec2 ruv2 = mat2(cos(an), -sin(an), sin(an), cos(an)) * rel * 1.1 + 0.66 * vec2(cos(tt.w * 3.1), sin(tt.w * 3.1));
      vec4 lt = texture2D(uFrostTex, ruv2 * 0.47 + 0.5);
      float R = 0.5 * (1.0 - exp(-age / 1.1));
      float dEff = length(rel) + 0.22 * lt.r / max(lt.g, 0.02) + 0.05 * snoise(rel * 9.0 + tt.w);
      float life = 1.0 - smoothstep(35.0, 50.0, age);
      float ls = smoothstep(R + 0.04, R - 0.04, dEff) * smoothstep(0.2, 0.6, lt.g) * life;
      if (ls > seen){ bright = max(bright, lt.b / max(lt.g, 0.02)); }
      seen = max(seen, ls);
      seenB = max(seenB, ls * 0.6);
    }
    vec3 ice = mix(vec3(0.45, 0.58, 0.76), vec3(0.97, 0.99, 1.0), bright) * (0.85 + 0.3 * smoothstep(0.8, 0.1, sd));
    ice += sun * 0.55 * bright;
    float spark = step(0.985, hash12(floor(fuv * 900.0))) * seen;
    float tw = 0.5 + 0.5 * sin(uTime * 2.2 + hash12(floor(fuv * 900.0) + 3.0) * 40.0);
    vec3 fc = mix(glass, ice, seen * (0.55 + 0.4 * bright));
    fc *= 0.75 + 0.35 * ((dot(N, L) + 0.9) / 1.9);
    // real window glass on top: deep and clear where it is bare, a true mirror at grazing angles,
    // a crisp window-light highlight (dulled where the ferns' crystals scatter it), and a thin cold
    // band of refracted light just inside the rim, where glass is thickest to the eye
    float bare = 1.0 - seen;
    vec3 Ef = env(refl);
    float frF = 0.04 + 0.96 * pow(1.0 - NdV, 5.0);
    fc = mix(fc, Ef, frF * 0.7);                                           // reflection only toward the rim (Fresnel)
    float nVarF = dot(fwidth(N), fwidth(N));
    float shinF = 180.0 / (1.0 + 180.0 * nVarF * 2.0);
    fc += vec3(1.0, 0.98, 0.94) * pow(NdH, shinF) * 0.35 * (0.3 + 0.7 * bare);
    fc += vec3(0.72, 0.86, 1.0) * smoothstep(0.78, 0.96, r) * (1.0 - smoothstep(0.96, 1.0, r)) * 0.22;
    emission += (spark * tw * (0.5 + 1.5 * exp(-sd * sd * 6.0)) * vec3(1.0, 0.95, 0.85) + sun * 0.08) * uFrost;
    body = mix(body, fc, uFrost);
  }
#endif

  // ---- Bubble Wrap: the ball wrapped in it; every bubble pops and slowly refills ----
  // Pale icy-blue plastic: a crinkled foil sheet between the bubbles; inflated bubbles are clear
  // glossy domes printed with fine dots; popped ones are flattened, wrinkled and dull.
#ifdef G_WRAP
  if (uWrap > 0.002){
    vec3 d = normalize(vDir);
    float rr;
    vec4 b = wrapBubble(d, rr);
    float inf = clamp(b.w, 0.0, 1.25);
    float seamM = smoothstep(0.7, 0.76, abs(d.y));                     // the heat-sealed seams: no bubbles there
    float inside = (1.0 - smoothstep(0.94, 1.0, rr)) * (1.0 - seamM);
    vec3 tq = (d - b.xyz * dot(d, b.xyz)) / uWrapN.y;                 // offset from the bubble's centre, in radii
    vec3 tdir = tq / max(length(tq), 1e-4);
    // the sheet: fine crinkled foil
    vec3 pert = 0.1 * vec3(snoise(d.xy * 90.0 + d.z * 31.0), snoise(d.yz * 90.0 + 5.0), snoise(d.zx * 90.0 + 9.0));
    // an inflated dome: steeper toward its edge
    float k = 0.55 * min(inf, 1.1);
    float slope = k * rr / sqrt(max(1.0 - rr * rr, 0.04));
    // popped: sharp little folds (creased noise), strongest in the middle of the dent
    vec3 fq = d * 55.0 + b.xyz * 13.0;
    vec3 folds = vec3(abs(snoise(fq.xy)) - 0.4, abs(snoise(fq.yz + 3.0)) - 0.4, abs(snoise(fq.zx + 7.0)) - 0.4);
    float popped = (1.0 - smoothstep(0.0, 0.8, inf)) * inside;
    // popped: a concave hollow (the slope turned inward), crinkled with sharp little folds
    float hollow = 0.5 * rr / sqrt(max(1.0 - rr * rr, 0.06));
    vec3 nObj = d + mix(pert, tdir * slope, inside * smoothstep(0.05, 0.4, inf)) - tdir * hollow * popped + folds * 0.9 * popped;
    // the seam: flat pressed plastic with fine parallel ridges
    nObj += vec3(0.0, 0.12 * sin(abs(d.y) * 420.0), 0.0) * seamM;
    vec3 Nw = normalize(uGroupRot * normalize(nObj));
    float ndl = dot(Nw, L);
    float ndh = clamp(dot(Nw, H), 0.0, 1.0);
    float ndv = clamp(dot(Nw, V), 0.0, 1.0);
    // translucent pale-blue plastic over a soft white inside; cooler blue in the shade
    vec3 lightC = vec3(0.55, 0.72, 0.95), shadeC = vec3(0.08, 0.18, 0.42);
    vec3 wc = mix(shadeC, lightC, smoothstep(-0.6, 0.9, ndl));
    wc *= 0.9 + 0.1 * smoothstep(0.0, 1.0, ndv);
    // through a dome: brighter in the middle, a darker refracting ring toward its edge
    float domeSee = inside * smoothstep(0.3, 0.9, inf);
    wc = mix(wc, wc * 1.12 + vec3(0.02, 0.03, 0.04), domeSee * (1.0 - smoothstep(0.2, 0.7, rr)));
    wc *= 1.0 - 0.45 * domeSee * smoothstep(0.55, 0.9, rr) * (1.0 - smoothstep(0.93, 1.0, rr));
    // light caught in the thin wall of the dome: a bright ring right at its edge
    wc += vec3(0.5, 0.62, 0.75) * domeSee * exp(-sq((rr - 0.93) / 0.05)) * (0.4 + 0.6 * smoothstep(-0.3, 0.8, ndl));
    // light passing through the clear dome pools on the far side of it, away from the lamp
    vec3 Lobj = normalize(L * uGroupRot);
    float pool = exp(-dot(tq + (Lobj - b.xyz * dot(Lobj, b.xyz)) * 0.9, tq + (Lobj - b.xyz * dot(Lobj, b.xyz)) * 0.9) / 0.12);
    wc += vec3(0.55, 0.68, 0.82) * pool * domeSee * 0.35;
    // the printed dots on the dome
    vec2 dq = vec2(dot(tq, normalize(cross(b.xyz, vec3(0.0, 1.0, 0.001)))), dot(tq, normalize(cross(b.xyz, normalize(cross(b.xyz, vec3(0.0, 1.0, 0.001))))))) * 8.0;
    vec2 dg = fract(dq + vec2(0.5 * step(0.5, fract(floor(dq.y) * 0.5)), 0.0)) - 0.5;
    float dw = fwidth(dq.x) + 1e-3;
    float dots = (1.0 - smoothstep(0.17 - dw, 0.17 + dw, length(dg))) * domeSee * (1.0 - smoothstep(0.75, 0.95, rr));
    wc += vec3(0.05, 0.06, 0.07) * dots * (0.5 + 0.5 * ndl);
    // gloss: inflated domes are bright and sharp; the popped plastic is dull, glinting on its folds
    float gl = mix(1.0, 0.25, popped);
    wc += vec3(1.0) * (2.0 * pow(ndh, 220.0) * gl + 0.06 * pow(ndh, 20.0));
    wc *= 1.0 - 0.4 * popped * smoothstep(0.9, 0.2, rr);              // the hollow catches shadow
    wc += vec3(1.0) * popped * 0.12 * pow(ndh, 40.0);
    wc += mix(env(reflect(-V, Nw)), vec3(lum(env(reflect(-V, Nw)))), 0.5) * (0.06 + pow(1.0 - ndv, 3.0)) * 0.8 * gl;
    wc *= 1.0 - 0.12 * popped;                                         // and a little greyer
    wc *= 1.0 - 0.25 * popped * smoothstep(0.25, 0.5, abs(folds.x) + abs(folds.y));   // shadowed creases
    body = mix(body, wc, uWrap);
  }
#endif


  // ---- Ink: black ink sinking through clear water, lit from behind ----
  // The water is bright and clear; the ink is the simulation (scene/inkSim.ts) seen through the
  // ball's lens: dense plumes nearly black, thinning to soft grey veils. The glass barely shows.
#ifdef G_INK
  if (uInk > 0.002){
    vec2 iq = p * (1.0 - 0.05 * T) + dN * 0.2;
    vec2 iuv = iq * 0.5 + 0.5;
    float rho = max(texture2D(uInkTex, iuv).x, 0.0);
    float rhoB = max(texture2D(uInkTex, iuv + vec2(0.005, -0.008)).x, 0.0);   // ink a little deeper in the water, softer
    float ink = 1.0 - exp(-3.4 * rho - 0.7 * rhoB);
    vec3 ic = vec3(0.7, 0.703, 0.707) * (1.0 - 0.98 * ink);
    ic *= 1.0 - 0.1 * pow(r, 6.0);
    ic = mix(ic, ic * 0.75, smoothstep(0.965, 1.0, r));                         // a faint glass edge
    ic += vec3(1.0) * (0.05 * pow(NdH, 800.0) + 0.04 * pow(1.0 - NdV, 4.0));
    emission += ic * uInk;
    body = mix(body, vec3(0.0), uInk);
  }
#endif

  // ---- pillow: a light cushion in plush boucle, printable ----
#ifdef G_SSS
  if (uSss > 0.002){
    vec3 dd = normalize(vDir);
    // the cloth: warm ivory, or whatever pattern / artist is chosen, printed on it
    vec3 ivory = vec3(0.93, 0.9, 0.845); // warm cream plush, like undyed boucle
    vec3 ink = clamp(mix(vec3(lum(base)), base, 1.05) * 1.25, 0.0, 1.0) * 0.86 + 0.12;
    vec3 cloth = mix(ivory, ink, uPrint);
    // the plush: a dense field of tiny rounded loops (boucle), each a little nub that catches
    // the light on top and shades the gaps around it. Two scales of loops, turned against each
    // other, so there is no grid. Fades to its average where the loops get smaller than a pixel.
    vec2 uvp = dd.xy + dd.z * vec2(0.37, 0.23);
    float fwp = max(fwidth(uvp.x), fwidth(uvp.y));
    // how much the loops would be smeared here (1 = round; large on the flattened sides)
    vec2 ex = dFdx(uvp), ey = dFdy(uvp);
    float stretch = (dot(ex, ex) + dot(ey, ey)) / (2.0 * abs(ex.x * ey.y - ex.y * ey.x) + 1e-12);
    float unstretched = 1.0 - smoothstep(1.6, 3.2, stretch);
    vec2 g = vec2(0.0);
    float h = 0.0;
    for (int k = 0; k < 2; k++){
      float F = k == 0 ? 58.0 : 96.0;
      mat2 rot = k == 0 ? mat2(1.0, 0.0, 0.0, 1.0) : mat2(0.80, 0.60, -0.60, 0.80);
      vec2 q = rot * uvp * F + float(k) * 13.7;
      vec2 cell = floor(q), fr = fract(q);
      float best = 9.0; vec2 bv = vec2(0.0);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
        vec2 o = vec2(float(i), float(j));
        vec2 jit = vec2(hash12(cell + o), hash12(cell + o + 7.31));
        vec2 v = o + 0.15 + 0.7 * jit - fr;
        float d2 = dot(v, v);
        if (d2 < best){ best = d2; bv = v; }
      }
      // a rounded nub: highest at its centre, falling to the gap
      float nub = 1.0 - smoothstep(0.0, 0.55, best);
      float vis = 1.0 - smoothstep(0.3, 0.62, fwp * F);       // only while a loop is bigger than ~2 px
      vis *= unstretched;                                       // and not where the cloth's sides would smear them
      float wk = k == 0 ? 0.62 : 0.38;
      h += wk * mix(0.5, nub, vis);
      // the slope points away from the nub's centre (in the uv plane, mapped back by the rotation)
      g += wk * vis * (transpose(rot) * (-bv)) * (1.0 - nub) * 1.6;
    }
    // large soft dents of the stuffing, so the surface isn't machine-even
    vec2 nq = dd.xy * 4.0 + dd.z * 2.3;
    float lumpy = fbm(nq + 0.4 * fbm(nq * 1.7));
    vec3 Nf = normalize(N + vec3(g * 0.55 + vec2(lumpy * 0.05, -lumpy * 0.04), 0.0));
    float wrapS = (dot(Nf, L) + 0.6) / 1.6;
    vec3 mm = cloth * (0.3 + 0.95 * wrapS * wrapS);
    mm *= 0.78 + 0.22 * smoothstep(-0.95, 0.4, N.y);             // soft studio fill from above
    // the loops shade their own gaps: deep between the nubs, open on top
    mm *= mix(0.74, 1.04, h);
    mm *= 1.0 + 0.04 * lumpy;
    // plush is matte: only a gentle sheen of fibres at the very edge, no halo
    float ndv = clamp(dot(Nf, V), 0.0, 1.0);
    mm += mix(cloth, vec3(1.0, 0.98, 0.95), 0.5) * pow(1.0 - ndv, 3.0) * 0.12 * (0.5 + 0.5 * wrapS) * (0.6 + 0.4 * h);
    // the stitched seam where the two faces meet
    float seam = exp(-sq(dd.z / 0.028));
    mm *= 1.0 - 0.4 * exp(-sq((abs(dd.z) - 0.055) / 0.02));
    mm = mix(mm, cloth * (0.25 + 0.6 * wrapS), seam * 0.5);
    body = mix(body, mm, uSss);
  }
#endif

  // ---- Pashgian: a cast-resin sphere, shot like a glass product photo ----
  // Colour in strata top to bottom (green, orange, red, violet), transparent: the
  // studio behind shows through, tinted by the body. Light gathers low in the
  // body; it deepens toward the rim, with a crisp bright refraction ring just
  // inside the edge and soft window highlights.
#ifdef G_RESIN
  if (uResin > 0.002){
    vec2 q = p * (1.0 - 0.22 * T);
    float layer = clamp(-q.y * 0.62 + 0.5 + 0.06 * q.x * q.x, 0.0, 1.0); // 0 top .. 1 bottom
    // smooth pours: each colour melts into the next
    vec3 strata = mix(uPal0, uPal1, smoothstep(0.18, 0.55, layer));
    strata = mix(strata, uPal2, smoothstep(0.45, 0.75, layer));
    strata = mix(strata, uPal3, smoothstep(0.68, 1.0, layer));
    strata = pow(strata, vec3(1.4)) * 0.85;
    vec2 so = (-p * 0.6 * T) * uOrbR * vec2(1.0 / uAspect, 1.0);
    vec3 behind = fieldColor(clamp(suv + so, 0.0, 1.0));
    vec3 glassC = behind * strata * 1.5 + strata * (0.22 + 0.25 * smoothstep(0.3, 0.9, layer));
    // deep, inky toward the rim (long paths through the body), glowing in the middle
    float rimBand = smoothstep(0.5, 0.97, r);
    glassC = mix(glassC, glassC * glassC * 1.6, rimBand * 0.7);
    glassC *= mix(1.0, 0.28, rimBand * rimBand);
    glassC += mix(vec3(1.0), strata, 0.4) * exp(-sq((r - 0.935) / 0.018)) * 0.3;
    // soft product-shot highlights, upper right: a large window and a small crisp point
    vec2 hq = (p - vec2(0.36, 0.42)) * vec2(1.0, 1.45);
    float win = (1.0 - smoothstep(0.11, 0.19, length(hq))) * smoothstep(-0.02, 0.06, dot(p - vec2(0.24, 0.3), vec2(0.6, 0.8)));
    glassC += vec3(1.0) * win * 0.34;
    glassC += vec3(1.0) * (1.0 - smoothstep(0.018, 0.032, length(p - vec2(0.56, 0.5)))) * 0.55;
    body = mix(body, glassC, uResin * 0.96);
  }
#endif

  // glossy surface: environment reflection + speculars (all non-mirror materials)
  // Turrell's field is matte and even, like fog: no sharp speculars in his mode
  // frost diffuses reflections (frosted, it glows rather than mirrors)
  float gloss = (1.0 - 0.85 * uAperFlat) * (1.0 - 0.55 * uDisc) * (1.0 - 0.6 * uStripes) * (1.0 - uMatte);
  gloss *= (1.0 - uStars) * (1.0 - uWrap) * (1.0 - uInk) * (1.0 - uFerroLook) * (1.0 - uBubble); // these draw their own reflections
  body += gloss * (env(refl) * (0.03 + 0.75 * fres) * (0.35 + 0.65 * max(uRefract, uClarity)) * (1.0 - 0.75 * uResin)
         + uLightColor * (0.2 * pow(NdH, 70.0) * uOrigin + 1.6 * pow(NdH, 300.0) * (1.0 - uOrigin)) * (1.0 - 0.75 * uSoft));
  // Pashgian: very high polish, a tight bright highlight and a crisp reflection at the rim
  body += uResin * (uLightColor * 2.4 * pow(NdH, 900.0) + env(refl) * 0.35 * fres);

  vec3 col = body;

  // time-of-day: a gentle tint and brightness, not a full white-balance shift
  vec3 tint = mix(vec3(1.0), uLightColor, 0.18) * uLightInt + uAmbient; // a touch of warmth only: strong orange would muddy blues into olive
  col *= tint;
  col += emission; // self-luminous: after the lighting, untouched by time of day

  // ---- generator 2: thin-film rim ----
  // A narrow oil-slick edge, not a rainbow wash: the film only shows at grazing
  // angles, and its thickness wanders slowly so the colours shift along the rim.
  float rim = pow(1.0 - NdV, 3.5);
  float filmD = 320.0 + 160.0 * snoise(vDir.xy * 1.7 + vDir.z + uTime * 0.03);
  vec3 film = thinFilm(NdV, filmD);
  float edgeLine = smoothstep(0.94, 0.995, r);
  float rimFade = (1.0 - 0.7 * uStars) * (1.0 - uGanz * 0.8) * (1.0 - uSoften * 0.85) * (1.0 - 0.7 * uResin) * (1.0 - 0.8 * uAperFlat) * (1.0 - 0.6 * uDisc) * (1.0 - 0.6 * uStripes) * (1.0 - 0.9 * uMatte);
  col += (rim * (film * 0.55 * uFilm + uLightColor * 0.08) + edgeLine * film * 0.1 * uFilm) * rimFade;

  col *= 1.0 + uSession * (uBreath - 0.5) * 0.18;

  // a bloom of light from inside the orb: warm-white at the core, palette-tinted outward
  if (uBloom > 0.001){
    vec3 bc = mix(vec3(1.0, 0.97, 0.9), palette(0.3 + r * 0.6), smoothstep(0.0, 0.9, r));
    col += bc * uBloom * (0.32 * (1.0 - r * r) + 0.06);
  }

  // Ganzfeld: dissolve the orb's edge into the surrounding field
  vec3 gfield = ganzField(vec2(0.0)) * tint;
  col = mix(col, gfield, uGanz * smoothstep(0.55, 1.0, r) * 0.65);

  // Only clear shells are see-through by alpha; refractive materials already
  // carry what is behind them in their colour. The rim stays solid.
  float alpha = mix(1.0 - uClarity * 0.85, 1.0, rim * 0.8 * (1.0 - uSoften));
  // Janssens: the outer third melts into the background
  alpha *= 1.0 - uSoften * smoothstep(0.45, 1.0, r) * 0.92;
  alpha *= 1.0 - uCreature;
  alpha = mix(alpha, bubbleA, clamp(uBubble, 0.0, 1.0));
  // a feathered outline: the last ~1.5 pixels of the silhouette fade out, so the edge is smooth at
  // any screen density instead of stair-stepped, and the bright rim never flickers along it.
  // Not for shapes that rise past the sphere (ferrofluid spikes, bubble wrap): MSAA covers those.
  float aaw = fwidth(pl) * 1.5 + 1e-4;
  float edgeAA = 1.0 - smoothstep(1.0 - aaw, 1.0 + aaw * 0.25, pl);
  alpha *= mix(edgeAA, 1.0, clamp(uFerroLook + uWrap, 0.0, 1.0));
  // the artist over a full scene
  col = artistGrade(col, p, uSceneArt.z);
  // sound: rings of soft shimmer over the skin
  col *= 1.0 + uSonic.x * (0.05 + 0.06 * sin(r * (10.0 + 9.0 * uSonic.z) - uSonicT));
  // never let a bad pixel reach the bloom
  if (!(col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0)) col = max(base, vec3(0.0));
  gl_FragColor = vec4(min(max(col, 0.0), vec3(12.0)), clamp(alpha, 0.0, 1.0));
}
`;
