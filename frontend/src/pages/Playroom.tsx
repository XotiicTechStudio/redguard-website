import { asset } from "../lib/asset";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Fingerprint, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import lines from "../lib/lines.json";
import { T, useSite } from "../lib/site";
import type { Voice } from "../lib/voice";
import { Eyes, Scare, useTorch } from "./Haunting";

const FACE = asset("jester/cutout.webp");
const said = (id: string) => lines.find((l) => l.id === id)!.text;
const pick = (n: number) => 1 + Math.floor(Math.random() * n);
const BUTTON = "min-h-12 rounded-md border border-hot bg-blood px-6 font-creep text-xl tracking-wide text-white transition-colors hover:bg-hot disabled:pointer-events-none disabled:opacity-50";

function Booth({ title, text, children, className = "" }: { title: string; text: string; children: ReactNode; className?: string }) {
  return <article className={`relative flex flex-col gap-5 border border-line bg-pit p-6 sm:p-8 ${className}`}>
    <header><h3 className="m-0 font-creep text-[2rem] font-normal leading-none"><T>{title}</T></h3><p className="m-0 mt-2 max-w-md text-mute"><T>{text}</T></p></header>{children}</article>;
}

const PRIZES = ["No snacks", "Light mode", "Say sorry", "Text mum", "Push-ups", "Clown name", "Freedom", "Drink water"];
function Wheel({ voice }: { voice: Voice }) {
  const [turn, setTurn] = useState(0), [spinning, setSpinning] = useState(false), [result, setResult] = useState(0), calm = useReducedMotion(), { t } = useSite();
  const spin = () => {
    const n = pick(8), target = 360 - (n - 1) * 45;               // segment 1 is at the top when the wheel stands at 0
    setSpinning(true); setResult(0); voice.effect("drip");
    setTurn((old) => old - (old % 360) + 360 * 5 + target + (Math.random() - 0.5) * 30);
    window.setTimeout(() => { setSpinning(false); setResult(n); voice.interject(`punish-${n}`); }, calm ? 300 : 4700);
  };
  return <Booth title="Wheel of punishment" text="You did it, so you spin it. No refunds." className="lg:row-span-2">
    <div className="relative mx-auto w-full max-w-[400px]">
      <span aria-hidden className="absolute -top-1 left-1/2 z-10 h-8 w-5 -translate-x-1/2 bg-bone [clip-path:polygon(0_0,100%_0,50%_100%)]" />
      <motion.svg viewBox="-104 -104 208 208" className="block w-full" animate={{ rotate: turn }} transition={{ duration: 4.6, ease: [0.12, 0.75, 0.12, 1] }} aria-hidden>
        <circle r="102" fill="#080506" stroke="#8b0000" strokeWidth="2.500" />
        {PRIZES.map((p, i) => <g key={p} transform={`rotate(${i * 45})`}>
          <path d="M0 0 L-37.500 -90.600 A98 98 0 0 1 37.500 -90.600Z" fill={i % 2 ? "#5e0612" : "#1b090d"} stroke="#080506" strokeWidth="1.500" />
          <text transform="translate(0 -56) rotate(-90)" textAnchor="middle" dominantBaseline="middle" fill="#f5edef" fontSize="10.500" fontFamily="Creepster">{t(p)}</text></g>)}
      </motion.svg>
      <span aria-hidden className="absolute inset-0 m-auto size-[33%] rounded-full border-2 border-crimson bg-ink" /><img src={FACE} alt="" className="absolute inset-0 m-auto w-[34%]" />
    </div>
    <p aria-live="polite" className="m-0 min-h-[3.4em] text-center font-creep text-2xl leading-tight text-hot">{result ? said(`punish-${result}`) : ""}</p>
    <button type="button" className={`${BUTTON} mt-auto`} disabled={spinning} onClick={spin}><T>{spinning ? "No way back now" : "Spin it"}</T></button>
  </Booth>;
}

function LieDetector({ voice }: { voice: Voice }) {
  const [holding, setHolding] = useState(false), [progress, setProgress] = useState(0), [verdict, setVerdict] = useState<{ n: number; score: number } | null>(null), trace = useRef<SVGPolylineElement>(null);
  const { interject } = voice;
  useEffect(() => {
    let frame = 0; const begun = performance.now(), points = Array.from({ length: 90 }, () => 0);
    const draw = (now: number) => {
      const share = holding ? Math.min(1, (now - begun) / 3200) : 0, wild = holding ? 4 + share * 26 : 1.5;
      points.shift(); points.push((Math.random() - 0.5) * wild * (Math.random() < 0.2 ? 2 : 0.7));
      trace.current?.setAttribute("points", points.map((p, i) => `${(i / 89) * 300},${35 + p}`).join(" "));
      if (holding) setProgress(share);
      if (holding && share >= 1) { const n = pick(3); setVerdict({ n, score: 96 + pick(4) }); setHolding(false); interject(`detect-${n}`); return; }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw); return () => cancelAnimationFrame(frame);
  }, [holding, interject]);
  const start = () => { setVerdict(null); setProgress(0); setHolding(true); }, stop = () => { setHolding(false); setProgress(0); };
  return <Booth title="Lie detector" text="Say &quot;I've been good&quot; and hold your finger on it.">
    <div className="flex items-center gap-5">
      <button type="button" aria-label="Hold to be tested" onPointerDown={start} onPointerUp={stop} onPointerLeave={() => holding && stop()} onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(); }} onKeyUp={stop} onContextMenu={(e) => e.preventDefault()}
        className="relative grid size-24 shrink-0 touch-none select-none place-items-center overflow-hidden rounded-full border-2 border-crimson bg-ink text-hot">
        <span aria-hidden className="absolute inset-x-0 bottom-0 bg-crimson" style={{ height: `${progress * 100}%` }} /><Fingerprint size={50} className="relative" aria-hidden /></button>
      <svg viewBox="0 0 300 70" preserveAspectRatio="none" aria-hidden className="h-[70px] min-w-0 flex-1 border border-line bg-ink"><polyline ref={trace} fill="none" stroke="#ff1738" strokeWidth="1.500" /></svg>
    </div>
    <p aria-live="polite" className="m-0 min-h-[3.2em]">{verdict ? <><span className="font-creep text-3xl text-hot">{verdict.score}% <T>guilty</T></span><span className="block text-mute">{said(`detect-${verdict.n}`)}</span></> : <span className="text-mute"><T>{holding ? "Keep holding. Don't blink." : "Accuracy: completely made up."}</T></span>}</p>
  </Booth>;
}

function Confession({ voice }: { voice: Voice }) {
  const [text, setText] = useState(""), [burning, setBurning] = useState(""), [answer, setAnswer] = useState(0), last = useRef(0);
  const confess = () => {
    let n = pick(4); if (n === last.current) n = (n % 4) + 1; last.current = n;
    setBurning(text.trim().slice(0, 160)); setText(""); setAnswer(n); voice.interject(`confess-${n}`);
    window.setTimeout(() => setBurning(""), 3800);
  };
  return <Booth title="Confess" text="Tell him what you did. It stays on this page and is sent nowhere.">
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) confess(); }}>
      <div className="relative"><input aria-label="Your confession" className="field min-h-12 text-[16px]" maxLength={160} value={text} onChange={(e) => setText(e.target.value)} placeholder={burning ? "" : "It was me who..."} autoComplete="off" />
        <AnimatePresence>{burning && <motion.span aria-hidden exit={{ opacity: 0 }} className="pointer-events-none absolute inset-x-3 top-3 whitespace-pre-wrap break-words text-[16px] text-hot">
          {[...burning].map((c, i) => <motion.span key={i} className="inline-block whitespace-pre" initial={{ y: 0, opacity: 1 }} animate={{ y: 40 + (i * 37) % 60, opacity: 0, scaleY: 2.2 }} transition={{ delay: 0.3 + ((i * 7919) % 100) / 70, duration: 1.7, ease: "easeIn" }}>{c}</motion.span>)}</motion.span>}</AnimatePresence></div>
      <button type="submit" disabled={!text.trim()} className={BUTTON}><T>Confess</T></button>
    </form>
    <p aria-live="polite" className="m-0 min-h-[2.6em] font-creep text-xl leading-tight text-hot">{answer ? said(`confess-${answer}`) : ""}</p>
  </Booth>;
}

function Forbidden({ voice }: { voice: Voice }) {
  const [presses, setPresses] = useState(0), [scare, setScare] = useState(false);
  const press = () => {
    const n = presses + 1; setPresses(n);
    if (n === 5) { voice.interject("button-5"); window.setTimeout(() => { voice.effect("sting"); setScare(true); }, 1400); } else if (n < 5) voice.interject(`button-${n}`);
  };
  const done = useCallback(() => { setScare(false); setPresses(6); voice.interject("button-6"); }, [voice.interject]);
  return <Booth title="Do not press this" text="There is nothing here. Move along." className="items-start">
    <button type="button" onClick={press} disabled={presses === 5} aria-label="The button you should not press" className="group relative mx-auto mt-2 grid size-32 place-items-center rounded-full bg-[#2a0d13] p-0 disabled:opacity-70">
      <span className="grid size-24 -translate-y-2 place-items-center rounded-full bg-blood font-creep text-2xl text-white shadow-[0_10px_0_#5e0612] transition-[transform,box-shadow] duration-75 group-hover:bg-hot group-active:translate-y-0 group-active:shadow-[0_1px_0_#5e0612]">{["No", "No!", "Stop", "Stop!", "Last one", "...", "Happy?"][Math.min(6, presses)]}</span></button>
    <p aria-live="polite" className="m-0 min-h-[1.6em] w-full text-center font-creep text-xl text-hot">{presses ? said(`button-${Math.min(6, presses)}`) : ""}</p>
    <Scare show={scare} onDone={done} />
  </Booth>;
}

const COUNT = 6, SECONDS = 30;
interface Hidden { id: number; x: number; y: number; size: number; turn: number; found: boolean }
function Hunt({ voice, close }: { voice: Voice; close: () => void }) {
  const torch = useTorch<HTMLDivElement>(), [faces, setFaces] = useState<Hidden[]>([]), [left, setLeft] = useState(SECONDS), [round, setRound] = useState(0), { interject, effect } = voice;
  const found = faces.filter((f) => f.found).length, won = found === COUNT && faces.length > 0, over = won || left === 0;
  useEffect(() => {
    const cells = Array.from({ length: 12 }, (_, i) => i).sort(() => Math.random() - 0.5).slice(0, COUNT);       // one per cell, so they never overlap
    setFaces(cells.map((c, id) => ({ id, x: (c % 4) * 23 + 4 + Math.random() * 12, y: Math.floor(c / 4) * 27 + 13 + Math.random() * 12, size: 54 + Math.random() * 34, turn: Math.random() * 80 - 40, found: false })));
    setLeft(SECONDS); interject("hunt-1");
  }, [round, interject]);
  useEffect(() => { if (over) return; const t = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000); return () => clearInterval(t); }, [over, round]);
  useEffect(() => { if (over) interject(won ? "hunt-2" : "hunt-3"); }, [over, won, interject]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close(), scroll = document.documentElement.style.overflow;
    window.addEventListener("keydown", key); document.documentElement.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", key); document.documentElement.style.overflow = scroll; };
  }, [close]);
  return createPortal(<motion.div ref={torch} data-game role="dialog" aria-modal aria-label="Find him in the dark" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="scan fixed inset-0 z-50 touch-none select-none overflow-hidden bg-[#2a0a10]" style={{ ["--x" as string]: "50vw", ["--y" as string]: "50vh" }}>
    {faces.map((f) => <button key={`${round}-${f.id}`} type="button" aria-label={`Hidden jester ${f.id + 1}`} disabled={f.found || over} onClick={() => { effect("drip"); setFaces((all) => all.map((o) => o.id === f.id ? { ...o, found: true } : o)); }}
      className="absolute border-0 bg-transparent p-0 transition-[transform,opacity] duration-500 disabled:scale-125 disabled:opacity-25" style={{ left: `${f.x}%`, top: `${f.y}%`, width: f.size }}><img src={FACE} alt="" draggable={false} className="block w-full" style={{ rotate: `${f.turn}deg` }} /></button>)}
    <div aria-hidden className="pointer-events-none absolute inset-0 transition-opacity duration-1000" style={{ opacity: over ? 0.35 : 1, background: "radial-gradient(circle 120px at var(--x) var(--y), transparent 0, rgb(8 5 6 / .25) 50%, rgb(8 5 6 / .99) 100%)" }} />
    {!over && <><Eyes x={8} y={30} size={70} delay={2} /><Eyes x={82} y={60} size={90} delay={5} /></>}
    <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4 sm:p-6"><p aria-live="polite" className="m-0 font-creep text-3xl"><span className="text-hot">{found}</span> / {COUNT}</p><p className="num m-0 font-creep text-3xl">{left}s</p>
      <button type="button" aria-label="Stop playing" onClick={close} className="grid size-11 place-items-center rounded-md border border-line-strong bg-ink hover:border-hot"><X size={20} /></button></div>
    {over && <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }} className="absolute inset-0 grid place-content-center justify-items-center gap-6 p-6 text-center">
      <p className="m-0 max-w-2xl font-creep text-[clamp(2rem,6vw,4rem)] leading-none [text-shadow:0_0_20px_#080506]">{said(won ? "hunt-2" : "hunt-3")}</p>
      <div className="flex gap-3"><button type="button" className={BUTTON} onClick={() => setRound(round + 1)}>Play again</button><button type="button" onClick={close} className="min-h-12 rounded-md border border-line-strong bg-ink px-6 font-creep text-xl hover:border-hot">Let me out</button></div></motion.div>}
  </motion.div>, document.body);
}

export function Playroom({ voice }: { voice: Voice }) {
  const [hunting, setHunting] = useState(false), stop = useCallback(() => setHunting(false), []);
  return <section id="playroom" aria-labelledby="playroom-title" className="relative border-t border-line">
    <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
      <h2 id="playroom-title" className="m-0 font-horror text-[clamp(1.5rem,4.4vw,3.2rem)] font-normal leading-[1.35]"><T>You're not leaving yet</T></h2>
      <p className="mb-10 mt-4 max-w-xl text-lg text-mute"><T>He gets bored easily. Play with him.</T></p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Wheel voice={voice} /><LieDetector voice={voice} /><Confession voice={voice} /><Forbidden voice={voice} />
        <Booth title="Find him in the dark" text="Six of him are hiding. You have thirty seconds and one bad torch.">
          <div aria-hidden className="relative min-h-32 flex-1 overflow-hidden bg-ink"><Eyes x={14} y={22} size={74} delay={0.3} /><Eyes x={62} y={48} size={104} delay={1.2} /></div>
          <button type="button" className={BUTTON} onClick={() => setHunting(true)}><T>Turn off the lights</T></button></Booth>
      </div>
    </div>
    <AnimatePresence>{hunting && <Hunt voice={voice} close={stop} />}</AnimatePresence>
  </section>;
}
