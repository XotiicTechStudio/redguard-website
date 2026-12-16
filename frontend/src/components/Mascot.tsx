import { asset } from "../lib/asset";
import type { MotionValue } from "framer-motion";
import { useEffect, useRef, useState } from "react";

const VERTEX = `attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
/* The picture is bent, not cut into puppets: every movement fades out softly, so nothing tears. Units are pixels of the 1254 px artwork. */
const FRAGMENT = `precision highp float;
varying vec2 uv;
uniform sampler2D art, jaw;
uniform float open, time, calm, glow, tilt;
uniform vec2 gaze, sway;
const vec4 BOX = vec4(400.0, 620.0, 440.0, 250.0);
float lip(float x){ return -2115.33 + x*(15.0361 + x*(-0.0304935 + x*(3.00012e-5 - x*1.23627e-8))); }
float roof(float x){ return -1193.2 + x*(10.306 + x*(-0.0216692 + x*(2.15187e-5 - x*8.64124e-9))); }
vec2 bell(vec2 q, vec2 at, float size, float phase){
  float near = exp(-dot(q - at, q - at) / (size * size));
  return vec2(sin(time * 1.1 + phase) * 7.0 - sway.x * 0.5, cos(time * 0.8 + phase) * 1.6) * near * calm;
}
void main(){
  vec2 q = uv * 1254.0;
  vec2 alpha = (q - vec2(627.0, 618.0)) / 1254.0;
  float edge = 1.0 - smoothstep(0.405, 0.492, length(alpha));
  if (edge <= 0.0) { gl_FragColor = vec4(0.0); return; }
  q -= bell(q, vec2(199.,459.), 78., 0.) + bell(q, vec2(1078.,595.), 78., 1.7) + bell(q, vec2(267.,992.), 60., 3.1) + bell(q, vec2(469.,1097.), 55., 4.2)
     + bell(q, vec2(631.,1119.), 60., 5.3) + bell(q, vec2(799.,1104.), 55., .9) + bell(q, vec2(997.,992.), 60., 2.3);
  vec2 c = q - vec2(627.0, 610.0);
  float head = 1.0 - smoothstep(0.35, 1.0, length(c / vec2(430.0, 500.0)));
  q -= sway * head;
  q.y -= sin(time * 0.75) * 3.0 * head * calm - open * 5.0 * head;
  c = q - vec2(627.0, 860.0);
  float a = tilt * head;
  q = vec2(627.0, 860.0) + vec2(c.x + a * c.y, c.y - a * c.x);

  vec2 l = (q - vec2(523.3, 534.0)) / vec2(62.0, 44.0), r = (q - vec2(722.7, 546.7)) / vec2(62.0, 44.0);
  float eyes = max(1.0 - smoothstep(0.25, 1.0, length(l)), 1.0 - smoothstep(0.25, 1.0, length(r)));
  vec3 color = texture2D(art, (q - gaze * eyes) / 1254.0).rgb;
  float lit = max(exp(-dot(l, l) * 1.4), exp(-dot(r, r) * 1.4));
  color *= mix(1.0, glow, clamp(lit * 1.6, 0.0, 1.0));
  color.r += max(0.0, glow - 1.0) * lit * 0.35;

  float u = (q.x - 621.7) / 205.0;
  if (abs(u) < 1.0) {
    float drop = open * 46.0 * (1.0 - u * u), low = lip(q.x) + drop;
    float throat = smoothstep(roof(q.x) + 14.0, roof(q.x) + 70.0, q.y) * (1.0 - smoothstep(low - 10.0, low, q.y)) * (1.0 - u * u);
    color += vec3(0.34, 0.0, 0.025) * throat * open * smoothstep(0.30, 0.04, max(color.r, color.g * 2.0));
    vec2 j = (vec2(q.x, q.y - drop) - BOX.xy) / BOX.zw;
    if (j.x > 0.0 && j.x < 1.0 && j.y > 0.0 && j.y < 1.0) { vec4 t = texture2D(jaw, j); color = mix(color, t.rgb * (1.0 - open * 0.12), t.a); }
  }
  gl_FragColor = vec4(color * edge, edge);
}`;

function load(src: string) {
  return new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
}

/** Two critically damped steps: it starts and stops gently and never overshoots or jitters, at any frame rate. */
class Glide {
  private mid = 0; value = 0;
  step(target: number, seconds: number, dt: number) {
    const k = 1 - Math.exp(-dt / (seconds / 2));
    this.mid += (target - this.mid) * k; this.value += (this.mid - this.value) * k;
    return this.value;
  }
}

/** The REDGUARD jester. Its eyes follow you, and its jaw follows the loudness of the voice. */
export function Mascot({ level, className = "", onPoke }: { level: MotionValue<number>; className?: string; onPoke?: () => void }) {
  const button = useRef<HTMLButtonElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [alive, setAlive] = useState(false);

  useEffect(() => {
    const el = canvas.current!, gl = el.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return;                                             // the still picture stays
    let stopped = false, frame = 0, visible = true;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const aim = { x: 0, y: 0, at: 0 };
    const look = (e: PointerEvent) => {
      const b = button.current?.getBoundingClientRect();
      if (!b) return;
      const dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height * 0.43), far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / 320);
      aim.x = (dx / far) * reach; aim.y = (dy / far) * reach; aim.at = performance.now();
    };
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible && !frame && !stopped && start) { last = performance.now(); frame = requestAnimationFrame(start); } });
    let start: ((now: number) => void) | null = null, last = 0;

    void Promise.all([load(asset("jester/jester.webp")), load(asset("jester/jaw.webp"))]).then((images) => {
      if (stopped) return;
      const program = gl.createProgram()!;
      for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const shader = gl.createShader(kind)!;
        gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const p = gl.getAttribLocation(program, "p");
      gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      images.forEach((image, i) => {
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.uniform1i(gl.getUniformLocation(program, i ? "jaw" : "art"), i);
      });
      const at = Object.fromEntries(["open", "time", "calm", "glow", "tilt", "gaze", "sway"].map((n) => [n, gl.getUniformLocation(program, n)]));
      const mouth = new Glide(), gx = new Glide(), gy = new Glide(), hx = new Glide(), hy = new Glide(), lean = new Glide(), shine = new Glide();
      let wander = { x: 0, y: 0, until: 0 }, dark = 5000, born = performance.now();
      start = (now) => {
        frame = 0;
        if (stopped || !visible) return;
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        const size = Math.min(1254, Math.round(el.clientWidth * Math.min(devicePixelRatio, 2)));
        if (size && el.width !== size) { el.width = el.height = size; gl.viewport(0, 0, size, size); }
        if (now - aim.at > 5000 && now > wander.until) wander = { x: Math.random() * 1.8 - 0.9, y: Math.random() * 1.2 - 0.5, until: now + 1800 + Math.random() * 3200 };
        const to = now - aim.at > 5000 ? wander : aim, still = reduced.matches, loud = level.get();
        const open = mouth.step(loud, loud > mouth.value ? 0.07 : 0.15, dt);
        // Now and then the eyes go out for a moment.
        const t = now - born, out = !still && t > dark && t < dark + 170;
        if (t > dark + 170) dark = t + 4000 + Math.random() * 6000;
        gl.uniform1f(at.open, open); gl.uniform1f(at.time, t / 1000); gl.uniform1f(at.calm, still ? 0 : 1);
        gl.uniform1f(at.glow, shine.step(out ? 0.05 : 1 + open * 0.7 + (still ? 0 : Math.sin(t / 900) * 0.1), 0.1, dt));
        gl.uniform2f(at.gaze, gx.step(to.x * 17, 0.22, dt), gy.step(to.y * 10, 0.22, dt));
        gl.uniform2f(at.sway, hx.step(still ? 0 : to.x * 11, 0.7, dt), hy.step(still ? 0 : to.y * 6, 0.7, dt));
        gl.uniform1f(at.tilt, lean.step(still ? 0 : to.x * 0.028 + Math.sin(t / 2600) * 0.014 + open * 0.012, 0.9, dt));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        frame = requestAnimationFrame(start!);
      };
      last = performance.now(); frame = requestAnimationFrame(start); setAlive(true);
    }, () => {});
    window.addEventListener("pointermove", look, { passive: true });
    seen.observe(el);
    return () => { stopped = true; cancelAnimationFrame(frame); seen.disconnect(); window.removeEventListener("pointermove", look); };
  }, [level]);

  return (
    <button ref={button} type="button" onClick={onPoke} aria-label="Poke the jester to make it talk" className={`relative block aspect-square rounded-full border-0 bg-transparent p-0 ${className}`}>
      {!alive && <img src={asset("jester/still.webp")} alt="" className="absolute inset-0 size-full [mask-image:radial-gradient(circle_closest-side,#000_82%,transparent_98%)]" />}
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
    </button>
  );
}
