import { asset } from "../lib/asset";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Voice } from "../lib/voice";

const FACE = asset("jester/cutout.webp");
const any = (max: number, min = 0) => min + Math.random() * (max - min);
const busyTyping = () => !!document.activeElement?.matches("input, textarea, select") || !!document.querySelector("dialog[open], [data-game]");

/** Keeps --x and --y on an element at the pointer, so the torch follows without any rendering. */
export function useTorch<E extends HTMLElement>() {
  const ref = useRef<E>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => { ref.current?.style.setProperty("--x", `${e.clientX}px`); ref.current?.style.setProperty("--y", `${e.clientY}px`); };
    window.addEventListener("pointermove", move, { passive: true }); window.addEventListener("pointerdown", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerdown", move); };
  }, []);
  return ref;
}

/** A pair of eyes in the dark. They follow the pointer, blink, and close when it comes too near. */
export function Eyes({ x, y, size, delay }: { x: number; y: number; size: number; delay: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [shut, setShut] = useState(false), [look, setLook] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, d = Math.hypot(dx, dy) || 1;
      setShut(d < 130); setLook({ x: (dx / d) * 16, y: (dy / d) * 9 });
    };
    window.addEventListener("pointermove", move, { passive: true }); return () => window.removeEventListener("pointermove", move);
  }, []);
  return <motion.div ref={box} aria-hidden className="pointer-events-none absolute" style={{ left: `${x}%`, top: `${y}%`, width: size }} initial={{ opacity: 0 }} animate={{ opacity: shut ? 0 : 1 }} transition={{ duration: shut ? 0.12 : 1.4, delay: shut ? 0 : delay }}>
    <svg viewBox="0 0 220 70" className="block w-full overflow-visible [filter:drop-shadow(0_0_9px_rgb(255_23_56/.7))]" style={{ animation: `blink ${5 + delay * 2}s ${delay}s infinite`, transformOrigin: "50% 50%" }}>
      {[[8, 1], [212, -1]].map(([from, side]) => <g key={from} transform={`translate(${from} 0) scale(${side} 1)`}>
        <path d="M0 14 Q46 8 88 48 Q40 66 0 14Z" fill="#ff1738" />
        <ellipse cx={48 + look.x * side} cy={35 + look.y * 0.5} rx="5" ry="15" fill="#080506" /></g>)}
    </svg></motion.div>;
}

/** Darkness with a torch. `on` is the visitor's own switch; now and then the lights also fail by themselves for a few seconds. */
export function Darkness({ on, voice, active }: { on: boolean; voice: Voice; active: boolean }) {
  const torch = useTorch<HTMLDivElement>(), calm = useReducedMotion();
  const [failed, setFailed] = useState(false), [eyes, setEyes] = useState<{ x: number; y: number; size: number; delay: number }[]>([]);
  const { interject, effect } = voice;
  useEffect(() => {
    if (!active || calm || on) { setFailed(false); return; }
    let back = 0, next = 0;
    const plan = (seconds: number) => { next = window.setTimeout(() => {
      if (document.hidden || busyTyping()) return plan(20);
      setFailed(true); effect("sting"); interject("dark-1");
      back = window.setTimeout(() => { setFailed(false); plan(any(150, 90)); }, 6500);
    }, seconds * 1000); };
    plan(any(60, 40));
    return () => { clearTimeout(next); clearTimeout(back); };
  }, [active, calm, on, interject, effect]);
  const dark = on || failed;
  useEffect(() => { if (dark) setEyes(Array.from({ length: 5 }, (_, i) => ({ x: [4, 78, 12, 70, 42][i] + any(8), y: [14, 22, 66, 74, 46][i] + any(10), size: any(120, 60), delay: any(2.5, 0.4) }))); }, [dark]);
  return createPortal(<AnimatePresence>{dark && <motion.div key="dark" ref={torch} aria-hidden className="pointer-events-none fixed inset-0 z-30" style={{ ["--x" as string]: "50vw", ["--y" as string]: "45vh" }}
    initial={{ opacity: 0 }} animate={{ opacity: calm || on ? 1 : [0, 0.7, 0.25, 1] }} exit={{ opacity: 0 }} transition={{ duration: on ? 0.5 : 0.9 }}>
    <div className="absolute inset-0" style={{ background: "radial-gradient(circle 190px at var(--x) var(--y), transparent 0, rgb(8 5 6 / .35) 45%, rgb(8 5 6 / .965) 100%)" }} />
    {eyes.map((e, i) => <Eyes key={i} {...e} />)}
  </motion.div>}</AnimatePresence>, document.body);
}

/** He looks around the edge of the window. Go near him and he is gone; be quick enough to click him and he complains. */
export function Peeker({ voice, active }: { voice: Voice; active: boolean }) {
  const calm = useReducedMotion(), [at, setAt] = useState<{ left: boolean; y: number } | null>(null), gone = useRef(0);
  const { interject } = voice;
  useEffect(() => {
    if (!active || calm) return;
    let timer = 0;
    const plan = (seconds: number) => { timer = window.setTimeout(() => {
      if (!document.hidden && !busyTyping()) { setAt({ left: Math.random() < 0.5, y: any(62, 18) }); gone.current = window.setTimeout(() => setAt(null), 7000); }
      plan(any(48, 22));
    }, seconds * 1000); };
    plan(any(26, 16));
    return () => { clearTimeout(timer); clearTimeout(gone.current); };
  }, [active, calm]);
  return createPortal(<AnimatePresence>{at && <motion.button key="peek" type="button" tabIndex={-1} aria-hidden onClick={() => { setAt(null); interject("peek-1"); }} onPointerEnter={() => { clearTimeout(gone.current); gone.current = window.setTimeout(() => setAt(null), 420); }}
    className="fixed z-20 size-[min(46vw,250px)] border-0 bg-transparent p-0" style={{ top: `${at.y}vh`, ...(at.left ? { left: 0 } : { right: 0 }) }}
    initial={{ x: at.left ? "-100%" : "100%", rotate: at.left ? 24 : -24 }} animate={{ x: at.left ? "-46%" : "46%", rotate: at.left ? 14 : -14, transition: { duration: 2.6, ease: [0.3, 0, 0.2, 1] } }} exit={{ x: at.left ? "-105%" : "105%", transition: { duration: 0.16 } }}>
    <img src={FACE} alt="" draggable={false} className="block size-full" /></motion.button>}</AnimatePresence>, document.body);
}

interface Stain { id: number; x: number; y: number; n: 1 | 2 | 3; width: number; length: number; flip: boolean }
/** Touch the wall and it bleeds. Cut from the same TextureLabs photo as the upper edge. */
export function Stains({ stains }: { stains: Stain[] }) {
  return <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
    <AnimatePresence>{stains.map((s) => <motion.div key={s.id} exit={{ opacity: 0, transition: { duration: 3 } }} className="absolute" style={{ left: s.x - s.width / 2, top: s.y - s.width, width: s.width, transform: s.flip ? "scaleX(-1)" : undefined }}>
      <motion.img src={asset("blood/drop.webp")} alt="" className="absolute left-1/2 top-0 w-[190%] max-w-none brightness-50" style={{ x: "-50%", height: s.width * 2.2 }} initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.18, ease: "easeOut" }} />
      <motion.span className="absolute left-0 block w-full overflow-hidden" style={{ top: s.width * 1.1 }} initial={{ height: 0 }} animate={{ height: [0, s.length * 0.18, s.length * 0.2, s.length * 0.62, s.length * 0.65, s.length] }} transition={{ duration: 7, times: [0, 0.1, 0.3, 0.5, 0.75, 1], ease: "easeInOut" }}>
        <img src={asset(`blood/drip-${s.n}.webp`)} alt="" className="absolute bottom-0 block w-full max-w-none brightness-[.58]" /></motion.span>
    </motion.div>)}</AnimatePresence></div>;
}
export function useStains() {
  const [stains, set] = useState<Stain[]>([]), id = useRef(0), timers = useRef(new Set<number>());
  useEffect(() => { const all = timers.current; return () => all.forEach(clearTimeout); }, []);
  const add = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as Element).closest("a, button, input, textarea, canvas, [data-text]")) return;
    const r = e.currentTarget.getBoundingClientRect(), key = ++id.current, width = any(15, 8);
    set((old) => [...old.slice(-11), { id: key, x: e.clientX - r.left, y: e.clientY - r.top, n: (1 + Math.floor(Math.random() * 3)) as 1 | 2 | 3, width, length: any(width * 9, width * 4), flip: Math.random() < 0.5 }]);
    const t = window.setTimeout(() => { timers.current.delete(t); set((old) => old.filter((s) => s.id !== key)); }, 20_000); timers.current.add(t);
  }, []);
  return { stains, add };
}

/** The one real jump scare. It only ever comes after the visitor ignored four warnings. No flashing, so it stays safe for photosensitive visitors. */
export function Scare({ show, onDone }: { show: boolean; onDone: () => void }) {
  const calm = useReducedMotion();
  useEffect(() => { if (show) { const t = window.setTimeout(onDone, 1900); return () => clearTimeout(t); } }, [show, onDone]);
  return createPortal(<AnimatePresence>{show && <motion.div key="scare" aria-hidden className="fixed inset-0 z-[60] grid place-items-center overflow-hidden bg-ink" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.7 } }} transition={{ duration: 0.08 }}>
    <motion.img src={FACE} alt="" className="w-[min(92vw,92vh)] max-w-none" initial={{ scale: calm ? 1 : 0.12 }} animate={calm ? { scale: 1 } : { scale: [0.12, 0.2, 1.9], x: [0, 0, 0, -14, 12, -9, 7, 0], rotate: [0, -3, 2, -2, 0] }} transition={{ duration: 1.5, scale: { duration: 0.62, times: [0, 0.6, 1], ease: "easeIn" } }} />
  </motion.div>}</AnimatePresence>, document.body);
}

/** The tab itself gets clingy while the visitor is somewhere else. */
export function useClingyTab(active: boolean, title: string, voice: Voice) {
  const { interject } = voice;
  useEffect(() => {
    document.title = title;
    if (!active) return;
    const calls = ["Where are you going?", "I can still see you.", "Come back.", "I'm waiting."];
    let timer = 0, left = 0;
    const change = () => {
      clearInterval(timer);
      if (document.hidden) { let i = 0; left = Date.now(); document.title = calls[0]; timer = window.setInterval(() => { document.title = calls[++i % calls.length]; }, 3000); }
      else { document.title = title; if (left && Date.now() - left > 8000) interject("back-1"); }
    };
    document.addEventListener("visibilitychange", change);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", change); };
  }, [active, title, interject]);
}
