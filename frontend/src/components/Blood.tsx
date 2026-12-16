import { asset } from "../lib/asset";
import { memo, useEffect, useRef, useState } from "react";
import drips from "./drips.json";

const at = (file: string) => asset(`blood/${file}.webp`);
const SHAPE = drips as unknown as Record<string, { w: number; h: number; c: number[] }>;
/** Where each drip leaves the splatter, as a share of it (measured on the original TextureLabs file). */
const DRIPS = { 1: [0.4507, 0.0373, 0.719], 2: [0.4896, 0.0343, 0.757], 3: [0.609, 0.0463, 0.74] } as const;
const RATIO = 470 / 670;
// left, width (share of the screen), smallest width in px, how much hides above the edge, mirrored, delay in s, drips, reach
const SPLATS: { x: number; w: number; min: number; rise: number; flip: boolean; delay: number; runs: (1 | 2 | 3)[]; wide?: boolean; thin?: number }[] = [
  { x: -0.2, w: 0.62, min: 640, rise: 0.56, flip: false, delay: 0.3, runs: [1, 2, 3] },
  { x: 0.5, w: 0.6, min: 600, rise: 0.57, flip: true, delay: 0.6, runs: [1, 2, 3] },
  { x: 0.16, w: 0.56, min: 520, rise: 0.63, flip: true, delay: 0.9, runs: [1, 2, 3], wide: true, thin: 0.92 },
  { x: 0.74, w: 0.5, min: 460, rise: 0.6, flip: false, delay: 1.2, runs: [1, 3], wide: true, thin: 0.9 },
  { x: 0.02, w: 0.5, min: 460, rise: 0.66, flip: true, delay: 1.0, runs: [2, 3], thin: 0.9 },
  { x: 0.36, w: 0.46, min: 440, rise: 0.67, flip: false, delay: 1.5, runs: [1, 2], wide: true, thin: 0.9 },
];

const VERTEX = `#version 300 es
in vec2 p; out vec2 uv; uniform vec4 rect; uniform vec2 screen; uniform float flip;
void main(){ uv = vec2(flip > 0.5 ? 1.0 - p.x : p.x, p.y); vec2 q = (rect.xy + p * rect.zw) / screen * 2.0 - 1.0; gl_Position = vec4(q.x, -q.y, 0.0, 1.0); }`;
/* The photo gives the shape. Its softened outline is used as thickness, and the light falls on that surface, so it looks wet and moves with the light. */
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv; out vec4 result;
uniform sampler2D tex; uniform vec2 size, light; uniform vec4 rect; uniform float mode, grown, head, bead, swell, line[33], thin, runner;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
float centre(float v){ float k = clamp(v, 0.0, 1.0) * 32.0; int i = int(min(k, 31.0)); return mix(line[i], line[i+1], k - float(i)); }
/* A running drip is two pieces of the photo: the trail stays where it ran, the bead (the photo's own tip) travels and is simply laid over it. */
float alphaAt(vec2 p, float lod){
  if (mode > 1.5) return textureLod(tex, p, lod).a;
  if (p.y > head || p.y < 0.0) return 0.0;
  float behind = head - p.y, x = p.x - mix(centre(p.y), centre(min(p.y, head)), 0.5);
  float trail = textureLod(tex, vec2(centre(p.y) + x / (1.0 + 0.34 * exp(-pow((p.y - runner) / (bead * 0.5), 2.0)) * step(0.0, runner)), p.y), lod).a * smoothstep(bead * 0.22, bead * 0.75, behind);
  float tip = textureLod(tex, vec2(centre(1.0 - behind) + x / (1.0 + swell * smoothstep(bead * 1.2, bead * 0.4, behind)), 1.0 - behind), lod).a * smoothstep(bead * 1.9, bead * 0.9, behind);
  return max(trail, tip);
}
/* Smooth blur: four samples of a small copy of the photo, so its pixels never show. */
float soft(vec2 p, float lod){ vec2 o = exp2(lod) * 0.75 / size; return 0.25 * (textureLod(tex, p + o * vec2(0.9, 0.4), lod).a + textureLod(tex, p + o * vec2(-0.4, 0.9), lod).a + textureLod(tex, p + o * vec2(-0.9, -0.4), lod).a + textureLod(tex, p + o * vec2(0.4, -0.9), lod).a); }
/* Where the spray lies dense it has run together into one wet mass; further out only real drops stay, the dust of the photo is dropped. */
vec2 pool(vec2 p){
  float wide = soft(p, 4.6), near = soft(p, 3.0), fine = soft(p, 1.6);
  float mass = smoothstep(0.30, 0.46, wide + (near - 0.5) * 0.42);
  float drop = textureLod(tex, p, 0.3).a * smoothstep(0.42, 0.75, soft(p, 1.2));
  float cover = max(mass, drop * smoothstep(0.02, 0.16, wide));
  return vec2(cover, mass * (0.22 + smoothstep(0.30, 0.62, wide + (near - 0.5) * 0.3) * 0.42 + wide * 0.22 + near * 0.16) + (1.0 - mass) * cover * fine * 0.5);
}
float heightAt(vec2 p){ return mode < 0.5 ? pool(p).y : alphaAt(p, 1.6) * 0.16 + alphaAt(p, 2.8) * 0.45 + alphaAt(p, 4.0) * 0.52; }
void main(){
  float a, h;
  if (mode < 0.5) {                                   // it soaks in from above, unevenly
    vec2 here = pool(uv); a = here.x; h = here.y;
    float soak = uv.y * 0.8 + noise(uv * 7.0) * 0.2 + noise(uv * 23.0) * 0.1;
    a *= smoothstep(soak - 0.02, soak + 0.05, grown * 1.2) * smoothstep(0.0, 0.05, 1.0 - uv.y) * smoothstep(0.0, 0.04, uv.x) * smoothstep(0.0, 0.04, 1.0 - uv.x);
  } else { a = alphaAt(uv, 0.4); h = heightAt(uv); }
  if (a < 0.01) discard;
  vec2 e = (mode < 0.5 ? 3.0 : 1.8) / size;
  float dx = heightAt(uv + vec2(e.x, 0)) - heightAt(uv - vec2(e.x, 0)), dy = heightAt(uv + vec2(0, e.y)) - heightAt(uv - vec2(0, e.y));
  float bump = mode < 0.5 ? 1.7 : 3.4;
  vec3 n = normalize(vec3(-dx * bump, -dy * bump, 0.55));
  vec2 at = rect.xy + uv * rect.zw;
  vec3 deep = vec3(0.205, 0.0, 0.008), fresh = vec3(0.47, 0.004, 0.016);
  vec3 c = mix(fresh, deep, smoothstep(0.15, 0.95, h)) * (0.86 + 0.28 * noise(at * 0.018));       // thick blood is nearly black, only its thin edge glows
  vec3 toLight = normalize(vec3((light - at - vec2(0.0, 420.0)) / 620.0, 0.75)), between = normalize(toLight + vec3(0, 0, 1));
  c *= 0.50 + 0.72 * max(dot(n, toLight), 0.0);
  float wet = smoothstep(0.22, 0.6, h);
  float shine = pow(max(dot(n, between), 0.0), 150.0) * 0.55 + pow(max(dot(n, normalize(vec3(-0.40, -0.60, 0.70))), 0.0), 60.0) * 0.34;
  c += vec3(0.98, 0.66, 0.62) * shine * wet;
  c += vec3(0.22, 0.0, 0.01) * pow(1.0 - n.z, 2.5) * wet * 0.6;                    // red light leaking through the rim
  result = vec4(c * a * thin, a);
}`;

interface Run { splat: number; n: 1 | 2 | 3; pos: number; speed: number; goal: number; until: number; swell: number; runner: number; nextRun: number; wait: number; reach: number }
interface Falling { x: number; y: number; v: number; size: number }

/** Blood along the upper edge, made only from TextureLabs InkPaint 347. It behaves like liquid: it sticks, gathers, lets go and runs. */
export const Blood = memo(function Blood() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const el = canvas.current!, gl = el.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) { setStill(true); return; }
    let stopped = false, frame = 0, visible = true, tick: ((now: number) => void) | null = null, last = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const aim = { x: innerWidth * 0.5, y: 120 }, lamp = { ...aim };
    const look = (e: PointerEvent) => { aim.x = e.clientX; aim.y = e.clientY + scrollY; };
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible && tick && !frame) { last = performance.now(); frame = requestAnimationFrame(tick); } });
    const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

    void Promise.all([innerWidth < 700 ? "body-800" : "body-1500", "drip-1", "drip-2", "drip-3", "drop"].map((f) => load(at(f)))).then((images) => {
      if (stopped) return;
      const program = gl.createProgram()!;
      for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const shader = gl.createShader(kind)!;
        gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { setStill(true); return; }
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const p = gl.getAttribLocation(program, "p");
      gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const textures = images.map((image) => {
        const t = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return { t, w: image.width, h: image.height };
      });
      const u = Object.fromEntries(["rect", "screen", "flip", "size", "light", "mode", "grown", "head", "bead", "swell", "line", "thin", "runner"].map((n) => [n, gl.getUniformLocation(program, n)]));
      const runs: Run[] = SPLATS.flatMap((s, i) => s.runs.map((n) => ({ splat: i, n, pos: 0, speed: 0, goal: 0, until: 0, swell: 0, runner: -1, nextRun: 14 + Math.random() * 30, wait: s.delay + 0.9 + Math.random() * 2.4, reach: 0.72 + Math.random() * 0.28 })));
      const falling: Falling[] = [];
      const born = performance.now();

      const draw = (texture: number, x: number, y: number, w: number, h: number, flip: boolean, mode: number) => {
        gl.bindTexture(gl.TEXTURE_2D, textures[texture].t);
        gl.uniform2f(u.size, textures[texture].w, textures[texture].h); gl.uniform4f(u.rect, x, y, w, h); gl.uniform1f(u.flip, flip ? 1 : 0); gl.uniform1f(u.mode, mode);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      /** Surface tension holds the bead until enough blood has gathered behind it, then it runs, slows down and sticks again. */
      const flow = (r: Run, t: number, dt: number) => {
        if (t < r.wait) return;
        if (calm) { r.pos = r.reach; return; }
        if (t > r.until) {
          const stuck = r.goal > 0.02 && Math.random() < 0.62, slowing = 1 - r.pos / r.reach;
          r.goal = r.pos >= r.reach - 0.004 ? 0 : stuck ? 0.002 : (0.05 + Math.random() ** 2 * 0.42) * (0.25 + 0.75 * slowing);
          r.until = t + (stuck ? 0.5 + Math.random() * 1.9 : 0.35 + Math.random() * 1.1);
        }
        r.speed += (r.goal - r.speed) * (1 - Math.exp(-dt / (r.goal > r.speed ? 0.22 : 0.4)));
        r.pos = Math.min(r.reach, r.pos + r.speed * dt);
        const full = r.speed < 0.03 ? 0.30 : 0.02;
        r.swell += (full - r.swell) * (1 - Math.exp(-dt / (full > 0.1 ? 1.3 : 0.25)));
        if (t > r.nextRun && r.pos > 0.4) {                         // fresh blood follows the old trail
          if (r.runner < 0) r.runner = 0;
          r.runner += dt * (0.10 + 0.20 * Math.abs(Math.sin(r.runner * 17 + r.splat)));
          if (r.runner > r.pos) { r.runner = -1; r.nextRun = t + 12 + Math.random() * 30; r.swell += 0.22; r.reach = Math.min(1, r.reach + 0.03); r.goal = 0.05; r.until = t + 0.5; if (Math.random() < 0.55) r.until = -1; }
        }
      };

      tick = (now) => {
        frame = 0;
        if (stopped || !visible) return;
        const dt = Math.min(0.05, (now - last) / 1000), t = (now - born) / 1000; last = now;
        const W = el.clientWidth, H = el.clientHeight, scale = Math.min(devicePixelRatio, W > 1600 ? 1.25 : 1.6);
        if (el.width !== Math.round(W * scale) || el.height !== Math.round(H * scale)) { el.width = Math.round(W * scale); el.height = Math.round(H * scale); }
        gl.viewport(0, 0, el.width, el.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        const ease = 1 - Math.exp(-dt / 0.6);
        lamp.x += (aim.x + Math.sin(t * 0.23) * W * 0.22 - lamp.x) * ease; lamp.y += (aim.y * 0.6 + Math.cos(t * 0.31) * 70 - lamp.y) * ease;
        gl.uniform2f(u.screen, W, H); gl.uniform2f(u.light, lamp.x, lamp.y);
        SPLATS.forEach((s, i) => {
          if (s.wide && W < 640) return;
          const w = Math.max(W * s.w, s.min), h = w * RATIO, x = W * s.x, y = -h * s.rise;
          gl.uniform1f(u.thin, s.thin ?? 1);
          for (const r of runs) if (r.splat === i) {
            flow(r, t, dt);
            if (r.pos <= 0.01) continue;
            const [left, width, top] = DRIPS[r.n], shape = SHAPE[r.n], dw = w * width, dh = dw * shape.h / shape.w, dx = x + w * (s.flip ? 1 - left - width : left), dy = y + h * top;
            gl.uniform1f(u.head, r.pos); gl.uniform1f(u.bead, Math.min(0.5, 1.5 * dw / dh)); gl.uniform1f(u.swell, r.swell); gl.uniform1f(u.runner, r.runner); gl.uniform1fv(u.line, shape.c);
            draw(r.n, dx, dy, dw, dh, s.flip, 1);
            if (r.until === -1) {                                  // too heavy: one drop lets go
              r.until = t + 2; const c = shape.c[Math.round(r.pos * 32)]; r.swell = 0;
              falling.push({ x: dx + dw * (s.flip ? 1 - c : c), y: dy + dh * r.pos, v: 0, size: Math.max(4.5, dw * 0.3) });
            }
          }
          gl.uniform1f(u.grown, calm ? 1 : Math.min(1, 1 - Math.exp(-Math.max(0, t - s.delay) * 0.95))); gl.uniform1f(u.runner, -1);
          draw(0, x, y, w, h, s.flip, 0);
        });
        for (let i = falling.length - 1; i >= 0; i--) {
          const d = falling[i];
          d.v += 1900 * dt; d.y += d.v * dt;
          const stretch = 1.25 + Math.min(1.6, d.v / 900);
          gl.uniform1f(u.thin, 1);
          draw(4, d.x - d.size / 2, d.y - d.size * stretch, d.size, d.size * stretch, false, 2);
          if (d.y > H + 60) falling.splice(i, 1);
        }
        frame = requestAnimationFrame(tick!);
      };
      last = performance.now(); frame = requestAnimationFrame(tick);
    }, () => setStill(true));
    window.addEventListener("pointermove", look, { passive: true });
    seen.observe(el);
    return () => { stopped = true; cancelAnimationFrame(frame); seen.disconnect(); window.removeEventListener("pointermove", look); };
  }, []);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-dvh min-h-[640px] select-none overflow-hidden [mask-image:linear-gradient(#000_78%,transparent)]">
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      {still && SPLATS.slice(0, 2).map((s, i) => <img key={i} src={at("body-1500")} alt="" className="absolute top-0 brightness-60" style={{ left: `${s.x * 100}%`, width: `max(${s.w * 100}vw, ${s.min}px)`, transform: `translateY(-${s.rise * 100}%) scaleX(${s.flip ? -1 : 1})` }} />)}
    </div>
  );
});

/** One short dried drip for cards and edges. */
export function SmallDrip({ left, width = 12, n = 2 }: { left: string; width?: number; n?: 1 | 2 | 3; delay?: number }) {
  return <span aria-hidden className="pointer-events-none absolute top-0 z-10 block overflow-hidden" style={{ left, width, height: width * 9 }}>
    <img src={at(`drip-${n}`)} alt="" className="absolute bottom-0 block w-full brightness-[.62] saturate-[.9]" /></span>;
}
