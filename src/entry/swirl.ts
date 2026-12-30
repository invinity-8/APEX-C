/** APEX 4.3 – the magic whirl in the old gate: one small fragment shader (no library), drawn at a modest resolution. */
const VERT = 'attribute vec2 p; varying vec2 v; void main(){ v = p; gl_Position = vec4(p, 0., 1.); }';
const FRAG = `precision mediump float; varying vec2 v; uniform float t, heat, dive, aspect, grey;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * n(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return s; }
void main(){
  vec2 q = vec2(v.x * aspect, v.y); float r = length(q) + 1e-4, a = atan(q.y, q.x), spin = t * (.22 + heat * .28 + dive * 2.) , tw = 2.6 / (r + .22);
  // unrolled into arms: angle twisted by depth
  float A = a + tw + spin; vec2 w = vec2(cos(A), sin(A)) * (1.1 + r * 1.6);
  float m = fbm(w * 2.1 + vec2(t * .12, -t * .3)), f = fbm(w * 4.7 - vec2(t * .35, 0.) + m * 1.6);
  float arms = pow(.5 + .5 * sin(A * 5. + m * 5.5), 2.2), rim = smoothstep(.15, 1., r), core = exp(-r * (4.6 - heat * 1.6 - dive * 1.4));
  vec3 deep = vec3(.008, .02, .06), blue = vec3(.05, .24, .72), cyan = vec3(.28, .82, 1.), white = vec3(.93, .99, 1.);
  vec3 c = mix(deep, blue, smoothstep(.25, .85, m) * (.7 + .3 * heat)); c = mix(c, cyan, arms * f * (.75 + heat * .5)); c += white * pow(f * arms, 3.) * (1.1 + heat); c += mix(cyan, white, .7) * core * (1. + heat * .7 + dive * .9);
  // sparks drawn inwards
  vec2 g = vec2(a * 3.8197 + tw * .6, r * 6. + t * (.9 + heat)); vec2 id = floor(g); float s = step(.965, h(id)) * smoothstep(.3, 0., length((fract(g) - .5) * vec2(1., .55))); c += white * s * (.35 + heat * .5) * rim;
  c *= .55 + .45 * heat + .3 * rim; c += dive * cyan * .22; c = mix(c, vec3(dot(c, vec3(.3, .55, .15))), grey);
  gl_FragColor = vec4(c, 1.);
}`;
export interface Swirl { set(o: { heat?: number; dive?: number }): void; stop(): void }
/** Runs the whirl in a canvas until stopped; null when the browser has no WebGL (the CSS background stays). */
export function startSwirl(canvas: HTMLCanvasElement, o: { scale?: number; fps?: number; grey?: number } = {}): Swirl | null {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) return null;
  const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; }, pr = gl.createProgram()!; gl.attachShader(pr, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null; gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const u = (n: string) => gl.getUniformLocation(pr, n), U = { t: u('t'), heat: u('heat'), dive: u('dive'), aspect: u('aspect'), grey: u('grey') }, want = { heat: 0, dive: 0 }, now = { heat: 0, dive: 0 }, calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; let raf = 0, last = 0, clock = 4, off = false;
  const size = () => { const w = Math.max(2, Math.round(canvas.clientWidth * (o.scale ?? 0.6))), h = Math.max(2, Math.round(canvas.clientHeight * (o.scale ?? 0.6))); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } gl.viewport(0, 0, w, h); return w / h; };
  const draw = (at: number) => {
    if (off) return; raf = requestAnimationFrame(draw); if (at - last < 1000 / (o.fps ?? 40) || document.hidden) return; const dt = Math.min(0.08, (at - last) / 1000); last = at; clock += dt * (calm ? 0.12 : 1);
    now.heat += (want.heat - now.heat) * Math.min(1, dt * 5); now.dive += (want.dive - now.dive) * Math.min(1, dt * 3.4);
    gl.uniform1f(U.aspect, size()); gl.uniform1f(U.t, clock); gl.uniform1f(U.heat, now.heat); gl.uniform1f(U.dive, now.dive); gl.uniform1f(U.grey, o.grey ?? 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  raf = requestAnimationFrame(draw);
  return { set: (x) => Object.assign(want, x), stop: () => { off = true; cancelAnimationFrame(raf); } };
}
