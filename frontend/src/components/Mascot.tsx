import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useEffect, useRef, useState } from "react";

type Point = [number, number];
const UPPER: Point[] = [[92, 262], [130, 318], [270, 318], [308, 262]], LOWER: Point[] = [[92, 262], [118, 372], [282, 372], [308, 262]];
const bezier = (p: Point[], t: number): Point => [0, 1].map((i) => (1 - t) ** 3 * p[0][i] + 3 * (1 - t) ** 2 * t * p[1][i] + 3 * (1 - t) * t * t * p[2][i] + t ** 3 * p[3][i]) as Point;
/** Pointed teeth along a curve, small at the corners of the mouth and long in the middle. */
function teeth(curve: Point[], amount: number, length: number, up: boolean): string {
  let path = "";
  for (let i = 0; i < amount; i++) {
    const from = 0.04 + (i / amount) * 0.92, to = 0.04 + ((i + 1) / amount) * 0.92, a = bezier(curve, from), b = bezier(curve, to), m = bezier(curve, (from + to) / 2);
    const size = length * (0.35 + 0.65 * Math.sin(Math.PI * (from + to) / 2)) * (i % 2 ? 1 : 0.82) * (up ? -1 : 1);
    path += `M${a}Q${(a[0] + m[0]) / 2} ${m[1] + size * 0.5} ${m[0]} ${m[1] + size}Q${(b[0] + m[0]) / 2} ${m[1] + size * 0.5} ${b}Z`;
  }
  return path;
}
const UPPER_TEETH = teeth(UPPER, 13, 34, false), LOWER_TEETH = teeth(LOWER, 11, 27, true);
const EYE = "M102 178C120 146 166 154 186 200C162 222 116 218 102 178Z";

function Eye({ x, y, closed, flip }: { x: MotionValue<number>; y: MotionValue<number>; closed: boolean; flip?: boolean }) {
  return (
    <g transform={flip ? "translate(400 0) scale(-1 1)" : undefined}>
      <path d={EYE} fill="#080506" stroke="#4a0a12" strokeWidth="5" strokeLinejoin="round" />
      <g clipPath="url(#m-eye)">
        {/* The whole face is mirrored, the direction of the look must not be. */}
        <motion.g style={{ x: useTransform(x, (v) => flip ? -v : v), y }}>
          <circle cx="146" cy="188" r="22" fill="#ff1738" opacity=".22" /><circle cx="146" cy="188" r="13" fill="#ff1738" /><circle cx="146" cy="188" r="5" fill="#fff2f2" />
        </motion.g>
        <motion.path d="M90 130H200V226H90Z" fill="#d9cccd" initial={false} animate={{ y: closed ? 0 : -100 }} transition={{ duration: 0.09 }} />
      </g>
      <path d="M134 214C130 246 139 258 134 282C131 296 143 296 141 282C138 260 146 244 143 217Z" fill="#a00018" />
      <path d="M92 152C118 126 168 132 192 178" fill="none" stroke="#2a0a0f" strokeWidth="7" strokeLinecap="round" />
    </g>
  );
}

/** An original character: a cracked porcelain jester. Its eyes follow you, and its jaw follows the voice. */
export function Mascot({ level, className = "", onPoke }: { level: MotionValue<number>; className?: string; onPoke?: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const toX = useMotionValue(0), toY = useMotionValue(0), x = useSpring(toX, { stiffness: 140, damping: 16 }), y = useSpring(toY, { stiffness: 140, damping: 16 });
  const tiltX = useTransform(x, [-17, 17], [-5, 5]);
  const jaw = useSpring(useTransform(level, (v) => v * 34), { stiffness: 900, damping: 38 });
  const head = useTransform(jaw, (v) => -v * 0.18);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let idle = 0, blink = 0, moved = 0;
    const look = (e: PointerEvent) => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const dx = e.clientX - (box.left + box.width / 2), dy = e.clientY - (box.top + box.height * 0.42), far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / 260);
      toX.set((dx / far) * 17 * reach); toY.set((dy / far) * 12 * reach); moved = Date.now();
    };
    const wander = () => {       // touch screens have no cursor to follow
      if (Date.now() - moved > 5000) { toX.set((Math.random() - 0.5) * 32); toY.set((Math.random() - 0.4) * 18); }
      idle = window.setTimeout(wander, 1400 + Math.random() * 2600);
    };
    const wink = () => { setClosed(true); setTimeout(() => setClosed(false), 130); blink = window.setTimeout(wink, 2500 + Math.random() * 4500); };
    window.addEventListener("pointermove", look, { passive: true });
    wander(); blink = window.setTimeout(wink, 3000);
    return () => { window.removeEventListener("pointermove", look); clearTimeout(idle); clearTimeout(blink); };
  }, [toX, toY]);

  return (
    <button ref={ref} type="button" onClick={onPoke} aria-label="Poke the jester to make it talk" className={`block border-0 bg-transparent p-0 ${className}`}>
      <svg viewBox="0 0 400 480" className="block w-full overflow-visible" style={{ animation: "breathe 7s ease-in-out infinite" }} aria-hidden>
        <defs>
          <clipPath id="m-eye"><path d={EYE} /></clipPath>
          <radialGradient id="m-face" cx=".42" cy=".3" r=".85"><stop offset="0" stopColor="#f5edef" /><stop offset=".55" stopColor="#d9cccd" /><stop offset="1" stopColor="#7c5a60" /></radialGradient>
          <linearGradient id="m-jaw" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#c8b6b9" /><stop offset="1" stopColor="#6d4a51" /></linearGradient>
        </defs>
        {/* collar */}
        <g stroke="#2a0509" strokeWidth="3" strokeLinejoin="round">
          <path d="M72 392L20 470L92 448L118 480L160 446L200 480L240 446L282 480L308 448L380 470L328 392Z" fill="#8b0000" />
          <path d="M96 392L70 446L122 430L160 452L200 430L240 452L278 430L330 446L304 392Z" fill="#1b090d" stroke="#c00020" />
          {[20, 118, 200, 282, 380].map((cx) => <circle key={cx} cx={cx} cy={cx === 20 || cx === 380 ? 472 : 481} r="8" fill="#c00020" />)}
        </g>
        <motion.g style={{ rotate: tiltX, originX: "200px", originY: "380px" }}>
          {/* hood and horns */}
          <g fill="#6f0008" stroke="#2a0509" strokeWidth="4" strokeLinejoin="round">
            <path d="M120 112C66 122 14 88 22 14C26 2 40 6 42 18C52 56 98 60 148 72Z" /><path d="M280 112C334 122 386 88 378 14C374 2 360 6 358 18C348 56 302 60 252 72Z" fill="#8b0000" />
            <path d="M200 40C100 40 48 120 56 220C60 290 84 360 130 402H270C316 360 340 290 344 220C352 120 300 40 200 40Z" fill="#3a060b" />
            <circle cx="30" cy="10" r="11" fill="#c00020" /><circle cx="370" cy="10" r="11" fill="#c00020" />
          </g>
          {/* the dark of the mouth */}
          <path d="M90 258H310C314 340 286 408 200 418C114 408 86 340 90 258Z" fill="#080204" />
          <ellipse cx="200" cy="372" rx="46" ry="20" fill="#5a0010" />
          <motion.g style={{ y: jaw }}>
            <path d="M92 262C118 372 282 372 308 262C312 330 288 384 236 416Q200 438 164 416C112 384 88 330 92 262Z" fill="url(#m-jaw)" stroke="#2a0a0f" strokeWidth="4" strokeLinejoin="round" />
            <path d={LOWER_TEETH} fill="#efe3d6" stroke="#4a2026" strokeWidth="1.500" />
            <path d="M200 426V402M180 418L184 404M220 418L216 404" stroke="#4a2026" strokeWidth="2.500" fill="none" strokeLinecap="round" />
          </motion.g>
          <motion.g style={{ y: head }}>
            <path d="M200 62C116 62 76 122 78 194C79 222 84 244 92 262C130 318 270 318 308 262C316 244 321 222 322 194C324 122 284 62 200 62Z" fill="url(#m-face)" stroke="#2a0a0f" strokeWidth="4" strokeLinejoin="round" />
            <path d={UPPER_TEETH} fill="#f7ede0" stroke="#4a2026" strokeWidth="1.500" />
            {/* cracks */}
            <path d="M232 64L222 96L240 118L228 148M240 118L262 130M222 96L204 104M84 210L104 224L100 244M318 224L298 236" fill="none" stroke="#4a2026" strokeWidth="2.500" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M200 80L213 102L200 124L187 102Z" fill="#c00020" stroke="#4a0a12" strokeWidth="2.500" />
            <Eye x={x} y={y} closed={closed} /><Eye x={x} y={y} closed={closed} flip />
            <path d="M192 226L184 250L196 246ZM208 226L216 250L204 246Z" fill="#2a0a0f" />
            {/* stitches where the grin was cut wider */}
            <path d="M92 262L76 240M74 250L86 238M82 260L94 250M308 262L324 240M326 250L314 238M318 260L306 250" stroke="#8b0000" strokeWidth="4" strokeLinecap="round" />
          </motion.g>
        </motion.g>
      </svg>
    </button>
  );
}
