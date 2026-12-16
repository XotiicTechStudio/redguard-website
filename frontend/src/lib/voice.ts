import { useMotionValue, type MotionValue } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { asset } from "./asset";
import lines from "./lines.json";
import type { WallEntry } from "./types";
import type { Who } from "./visitor";

interface Line { id: string; group: string; text: string }
const SCRIPT = lines as Line[];
const byId = new Map(SCRIPT.map((l) => [l.id, l])), byText = new Map(SCRIPT.map((l) => [l.text.toLowerCase(), l]));
const group = (name: string) => SCRIPT.filter((l) => l.group === name);
const url = (clip: string) => asset(`audio/${clip}.mp3`);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const reading = (text: string) => 1200 + text.length * 55;
/** Browsers stay silent until the visitor clicked or typed something. */
const allowed = () => navigator.userActivation?.hasBeenActive ?? true;

/** Goes through everything once, in random order, before anything comes back. */
class Bag<T> {
  private left: T[] = [];
  constructor(private all: T[]) {}
  next(): T | undefined {
    if (!this.left.length) this.left = [...this.all].sort(() => Math.random() - 0.5);
    return this.left.pop();
  }
}

export interface Show { entries: WallEntry[]; listLoaded: boolean; custom: string[] }
export interface Voice {
  level: MotionValue<number>; line: string; speaking: boolean; muted: boolean;
  start: (who: Who) => void; stop: () => void; skip: () => void; interject: (id: string) => void; effect: (clip: string) => void;
  setMuted: (muted: boolean) => void;
}

/** The jester's act. He greets the visitor and then keeps going on his own: made-up crimes, taunts, and real reasons from the public list. */
export function useVoice(show: Show): Voice {
  const level = useMotionValue(0);
  const [line, setLine] = useState(""), [speaking, setSpeaking] = useState(false), [muted, mute] = useState(false);
  const parts = useRef<{ context: AudioContext; analyser: AnalyserNode; voice: HTMLAudioElement; loop: HTMLAudioElement } | null>(null);
  const silent = useRef(false), run = useRef(0), cut = useRef<(() => void) | null>(null), urgent = useRef<string | null>(null), data = useRef(show);
  data.current = show;

  const setup = useCallback(() => {
    if (parts.current) return parts.current;
    const context = new AudioContext(), analyser = context.createAnalyser(), voice = new Audio(), loop = new Audio(url("ambient"));
    analyser.fftSize = 1024;
    context.createMediaElementSource(voice).connect(analyser).connect(context.destination);
    loop.loop = true; loop.volume = 0.3;
    return parts.current = { context, analyser, voice, loop };
  }, []);

  const hum = useCallback(() => { const { context, loop } = setup(); void context.resume(); if (loop.paused) loop.play().catch(() => {}); }, [setup]);

  /** Play one recording. Resolves when it ends or is cut short; false means it could not play. */
  const recorded = useCallback((clip: string) => new Promise<boolean>((done) => {
    const { context, analyser, voice } = setup();
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const end = (ok: boolean) => { cancelAnimationFrame(frame); cut.current = null; voice.onended = voice.onerror = null; voice.pause(); level.set(0); done(ok); };
    const follow = () => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      level.set(Math.min(1, Math.max(0, Math.sqrt(sum / samples.length) - 0.02) * 3.4));        // the mascot smooths this
      frame = requestAnimationFrame(follow);
    };
    void context.resume();
    voice.src = url(clip);
    voice.onended = () => end(true); voice.onerror = () => end(false); cut.current = () => end(true);
    voice.play().then(follow, () => end(false));
  }), [setup, level]);

  /** Anything that was never recorded (a custom reason, or lines the owner wrote) is read by the visitor's own device, pitched low. */
  const spoken = useCallback((text: string) => new Promise<boolean>((done) => {
    const synth = window.speechSynthesis, voices = synth?.getVoices().filter((v) => v.lang.toLowerCase().startsWith("en")) ?? [];
    if (!voices.length) return done(false);
    const voice = voices.find((v) => /\b(guy|christopher|ryan|eric|david|george|daniel|arthur|mark|james)\b|uk english male/i.test(v.name)) ?? voices[0];
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.pitch = 0.35; u.rate = 0.82;
    let frame = 0, begun = 0;
    const limit = window.setTimeout(() => end(true), reading(text) * 2.2);
    const end = (ok: boolean) => { clearTimeout(limit); cancelAnimationFrame(frame); cut.current = null; u.onend = u.onerror = u.onstart = null; synth.cancel(); level.set(0); done(ok); };
    const move = (now: number) => {                       // no access to this sound, so the mouth follows a speech-like rhythm
      const t = (now - begun) / 1000;
      level.set(Math.max(0, Math.sin(t * 23) * 0.45 + Math.sin(t * 14.3 + 1) * 0.35 + 0.15) * (Math.sin(t * 3.1) > -0.8 ? 0.8 : 0.1));
      frame = requestAnimationFrame(move);
    };
    u.onstart = () => { begun = performance.now(); frame = requestAnimationFrame(move); };
    u.onend = () => end(true); u.onerror = () => end(false); cut.current = () => end(true);
    synth.speak(u);
  }), [level]);

  const start = useCallback((who: Who) => {
    const me = ++run.current, on = () => run.current === me;
    const pause = async (ms: number) => { for (let t = 0; t < ms && on() && !urgent.current; t += 100) await wait(100); };
    const deliver = async (text: string, clip?: string, shown = text) => {
      while (on() && document.hidden) await wait(300);
      if (!on()) return;
      setLine(shown);
      if (silent.current || !allowed()) return pause(reading(text));
      hum();
      setSpeaking(true);
      const ok = (clip && await recorded(clip)) || (on() && !silent.current && await spoken(text));
      setSpeaking(false);
      if (!ok) await pause(reading(text));
    };
    const laugh = async (clip: string) => { if (on() && !silent.current && !document.hidden && allowed()) { setSpeaking(true); await recorded(clip); setSpeaking(false); } };
    const perform = (l: Line) => deliver(l.text, l.id);
    const roasts = new Bag(group("roast")), taunts = new Bag(group("taunt")), intros = new Bag(group("intro")), outros = new Bag(group("outro"));
    let mine: Bag<string> | null = null, mineKey = "", list = new Bag<WallEntry>([]), listKey = "", mentionedEmpty = false;

    void (async () => {
      const hello = byId.get(`welcome-${who}`)!;
      let greeted = false;
      for (let turn = 0; on(); turn++) {
        if (urgent.current) { const l = byId.get(urgent.current); urgent.current = null; if (l) await perform(l); await pause(900); continue; }
        if (!greeted) {                                    // after a reload he waits for the first click to be heard
          const heard = allowed();
          await perform(hello);
          if (heard) await laugh("laugh");
          greeted = heard || turn > 0;
          await pause(700);
          continue;
        }
        const { entries, listLoaded, custom } = data.current;
        if (entries.map((e) => e.id).join() !== listKey) { listKey = entries.map((e) => e.id).join(); list = new Bag(entries); }
        if (custom.join("\n") !== mineKey) { mineKey = custom.join("\n"); mine = custom.length ? new Bag(custom) : null; }
        if (turn % 4 === 3 && entries.length) {
          const entry = list.next()!, known = byText.get(entry.reason.toLowerCase());
          await perform(intros.next()!);
          await pause(250);
          await deliver(known ? entry.reason : `${entry.server_name}. ${entry.reason}`, known?.id, `${entry.server_name}: ${entry.reason}`);
          await pause(350);
          if (Math.random() < 0.6) await perform(outros.next()!);
        } else if (turn % 4 === 3 && listLoaded && !entries.length && !mentionedEmpty) { mentionedEmpty = true; await perform(byId.get("list-empty")!); }
        else if (mine && turn % 2 === 1) { const text = mine.next()!; await deliver(text, byText.get(text.toLowerCase())?.id); }
        else await perform((turn % 3 === 2 ? taunts : roasts).next()!);
        if (turn % 5 === 4) await laugh(Math.random() < 0.65 ? "laugh" : "laugh-2");
        await pause(1100 + Math.random() * 1500);
      }
    })();
  }, [recorded, spoken, hum]);

  const stop = useCallback(() => { run.current++; cut.current?.(); setLine(""); setSpeaking(false); }, []);
  useEffect(() => {
    const hide = () => { if (document.hidden) { cut.current?.(); parts.current?.loop.pause(); } else if (!silent.current && parts.current) hum(); };
    window.speechSynthesis?.getVoices();                   // Chrome loads the list only after the first question
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      run.current++; cut.current?.();
      const p = parts.current;
      if (p) { p.loop.pause(); void p.context.close(); parts.current = null; }
    };
  }, [hum]);

  return {
    level, line, speaking, muted, start, stop,
    skip: useCallback(() => { urgent.current = [...group("roast"), ...group("taunt")][Math.floor(Math.random() * (group("roast").length + group("taunt").length))].id; cut.current?.(); }, []),
    interject: useCallback((id: string) => { urgent.current = id; cut.current?.(); }, []),
    effect: useCallback((clip: string) => { if (!silent.current) { const a = new Audio(url(clip)); a.volume = 0.45; a.play().catch(() => {}); } }, []),
    setMuted: useCallback((value: boolean) => { silent.current = value; mute(value); if (value) { cut.current?.(); parts.current?.loop.pause(); } }, []),
  };
}
