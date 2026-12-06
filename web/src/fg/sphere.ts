// The Toli voice sphere: a glass bubble with neon ribbons swirling inside, a thin glowing rim and a dark centre
// (in the spirit of AmazingUI's "Spheres" AI-assistant studies; original shader, not their artwork).
//
// One shared WebGL canvas renders the sphere once per frame; every <Orb> on the page copies that frame into its
// own small 2D canvas. So ten orbs cost one shader pass, not ten WebGL contexts. Orbs off-screen are skipped, the
// loop stops when none are visible or the tab is hidden, and reduced-motion gets a single still frame.

type Slot = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; live: () => boolean; visible: boolean };

const SIZE = 320;
const slots = new Set<Slot>();
let gl: WebGLRenderingContext | null = null;
let glCanvas: HTMLCanvasElement | null = null;
let uRes: WebGLUniformLocation | null = null, uT: WebGLUniformLocation | null = null, uA: WebGLUniformLocation | null = null;
let raf = 0, energy = 0, failed = false, clock = 0, last = 0;
const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const FS = `precision highp float;
uniform vec2 r; uniform float t; uniform float a;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
vec3 hue(float x){ return .5 + .5 * cos(6.2832 * (x + vec3(0., .33, .67))); }
void main(){
  vec2 uv = (gl_FragCoord.xy * 2. - r) / r.y;
  float d = length(uv), R = .78, px = 2.5 / r.y;
  float ang = atan(uv.y, uv.x);
  // soft outer halo, colour turning slowly around the sphere
  float halo = exp(-max(d - R, 0.) * (11. - a * 4.)) * (.42 + a * .45);
  vec3 hc = mix(vec3(.25, .55, 1.), vec3(.95, .3, .9), .5 + .5 * sin(ang * 1. + t * .5));
  vec3 col = hc * halo; float alpha = halo;
  float inside = 1. - smoothstep(R - px, R, d);
  if (inside > 0.) {
    vec2 p = uv / R; float rr = length(p); float z = sqrt(max(1. - rr * rr, 0.));
    // lens: ribbons bend toward the edge like they're seen through glass
    float lr = rr * (1.15 - .25 * z);
    vec3 c = vec3(.012, .014, .045);
    float sw = t * (.55 + a * 1.2);
    // a few thin ribbons: mostly cyan, blue and violet, one magenta and one warm accent
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float warp = n(p * 1.6 + vec2(sw * .3 + fi * 3.1, -sw * .22)) * 1.6;
      float w = ang + lr * (5.5 + fi * .9) - sw * (.9 + fi * .21) + warp + fi * 1.9;
      float s1 = abs(sin(w * .5));
      float band = pow(s1, 46. - a * 14.);
      float halo2 = pow(s1, 9.) * .16;                                       // soft light around each ribbon
      float ring = smoothstep(.22, .62, lr) * smoothstep(1.03, .74, lr);     // dark centre, fade at the rim
      vec3 tint = i == 0 ? vec3(.35, .75, 1.) : i == 1 ? vec3(.45, .4, 1.) : i == 2 ? vec3(.95, .35, .9) : vec3(1., .62, .35);
      float wgt = i == 3 ? .55 : 1.;
      c += tint * (band * 1.5 + halo2) * ring * wgt * (1. + a * .6);
    }
    c += vec3(.06, .08, .22) * smoothstep(.9, .3, lr) * (1. - smoothstep(0., .3, lr)) * .6;   // faint blue depth
    // inner shine where ribbons cross the front of the sphere
    c += vec3(.45, .55, 1.) * pow(z, 6.) * .05;
    // thin bright rim (fresnel) and a glassy highlight top-left
    float fres = pow(1. - z, 3.);
    c += mix(vec3(.5, .7, 1.), vec3(.9, .55, 1.), .5 + .5 * sin(ang + t * .6)) * fres * (.9 + a * .4);
    c += smoothstep(R * .9, R, d) * smoothstep(R, R - px * 1.5, d) * .35;
    c += vec3(1.) * smoothstep(.42, 0., length(p - vec2(-.38, .46))) * .16;
    col = mix(col, c, inside); alpha = mix(alpha, 1., inside);
  }
  gl_FragColor = vec4(col * alpha, alpha);
}`;

function init(): boolean {
  if (gl || failed) return !!gl;
  glCanvas = document.createElement("canvas");
  glCanvas.width = glCanvas.height = SIZE;
  gl = glCanvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false }) as WebGLRenderingContext | null;
  if (!gl) { failed = true; return false; }
  const sh = (ty: number, src: string) => { const s = gl!.createShader(ty)!; gl!.shaderSource(s, src); gl!.compileShader(s); return s; };
  const pr = gl.createProgram()!;
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}"));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { failed = true; gl = null; return false; }
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  uRes = gl.getUniformLocation(pr, "r"); uT = gl.getUniformLocation(pr, "t"); uA = gl.getUniformLocation(pr, "a");
  return true;
}

function frame(now: number) {
  raf = 0;
  const shown = [...slots].filter((s) => s.visible);
  if (!gl || !glCanvas || !shown.length || document.hidden) return;
  const dt = last ? Math.min(.05, (now - last) / 1000) : 0; last = now;
  const anyLive = shown.some((s) => s.live());
  energy += ((anyLive ? 1 : 0) - energy) * .08;
  clock += dt * (1 + energy * 1.4);
  gl.viewport(0, 0, SIZE, SIZE);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(uRes, SIZE, SIZE); gl.uniform1f(uT, still ? 4 : clock); gl.uniform1f(uA, energy);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  for (const s of shown) { s.ctx.clearRect(0, 0, s.canvas.width, s.canvas.height); s.ctx.drawImage(glCanvas, 0, 0, s.canvas.width, s.canvas.height); }
  if (!still) raf = requestAnimationFrame(frame);
}
const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });

const io = typeof IntersectionObserver !== "undefined"
  ? new IntersectionObserver((es) => { for (const e of es) for (const s of slots) if (s.canvas === e.target) s.visible = e.isIntersecting; kick(); }, { rootMargin: "40px" })
  : null;

/** Attach a canvas to the shared sphere. Returns a detach function. False result = no WebGL (CSS fallback shows). */
export function attachSphere(canvas: HTMLCanvasElement, live: () => boolean): (() => void) | null {
  if (!init()) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const slot: Slot = { canvas, ctx, live, visible: !io };
  slots.add(slot);
  io?.observe(canvas);
  kick();
  return () => { slots.delete(slot); io?.unobserve(canvas); };
}
export const wakeSphere = kick;
