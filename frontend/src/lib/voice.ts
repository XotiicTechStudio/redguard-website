import { useMotionValue, type MotionValue } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Who } from "./visitor";

export type Clip = "welcome-boy" | "welcome-girl" | "welcome-trouble" | "line-1" | "line-2" | "line-3" | "five-stars" | "laugh" | "drip" | "sting" | "ambient";
const url = (clip: Clip) => `/assets/audio/${clip}.mp3`;

export interface Voice {
  level: MotionValue<number>; speaking: boolean; muted: boolean; ambient: boolean; blocked: boolean;
  say: (clip: Clip) => void; welcome: (who: Who) => void; replay: () => void; stop: () => void; effect: (clip: Clip) => void;
  setMuted: (muted: boolean) => void; toggleAmbient: () => void;
}

/** Nothing plays until the visitor clicks something. `level` follows the loudness and moves the mascot's jaw. */
export function useVoice(): Voice {
  const level = useMotionValue(0);
  const [speaking, setSpeaking] = useState(false), [muted, mute] = useState(false), [ambient, setAmbient] = useState(false), [blocked, setBlocked] = useState(false);
  const parts = useRef<{ context: AudioContext; analyser: AnalyserNode; voice: HTMLAudioElement; loop: HTMLAudioElement } | null>(null);
  const last = useRef<Clip>("welcome-trouble"), silent = useRef(false), frame = useRef(0);

  const setup = useCallback(() => {
    if (parts.current) return parts.current;
    const context = new AudioContext(), analyser = context.createAnalyser(), voice = new Audio(), loop = new Audio(url("ambient"));
    analyser.fftSize = 512;
    context.createMediaElementSource(voice).connect(analyser).connect(context.destination);
    loop.loop = true; loop.volume = 0.35;
    const samples = new Uint8Array(analyser.fftSize);
    const follow = () => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      const loud = Math.min(1, Math.sqrt(sum / samples.length) * 4.5);
      level.set(Math.max(loud, level.get() * 0.8));              // opens fast, closes softly
      frame.current = requestAnimationFrame(follow);
    };
    const rest = () => { cancelAnimationFrame(frame.current); level.set(0); setSpeaking(false); };
    voice.onplay = () => { cancelAnimationFrame(frame.current); setSpeaking(true); follow(); };
    voice.onpause = rest; voice.onended = rest;
    return parts.current = { context, analyser, voice, loop };
  }, [level]);

  const say = useCallback((clip: Clip) => {
    last.current = clip;
    if (silent.current) return;
    const { context, voice } = setup();
    void context.resume();
    voice.src = url(clip);
    voice.play().then(() => setBlocked(false), (e: DOMException) => { if (e.name !== "AbortError") setBlocked(true); });
  }, [setup]);

  const setMuted = useCallback((value: boolean) => {
    silent.current = value; mute(value);
    if (value) { parts.current?.voice.pause(); parts.current?.loop.pause(); setAmbient(false); }
  }, []);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    const p = parts.current;
    if (p) { p.voice.pause(); p.loop.pause(); void p.context.close(); parts.current = null; }
  }, []);

  return {
    level, speaking, muted, ambient, blocked, say, setMuted,
    welcome: useCallback((who: Who) => say(`welcome-${who}`), [say]),
    replay: useCallback(() => say(last.current), [say]),
    stop: useCallback(() => parts.current?.voice.pause(), []),
    effect: useCallback((clip: Clip) => { if (!silent.current) { const a = new Audio(url(clip)); a.volume = 0.5; a.play().catch(() => {}); } }, []),
    toggleAmbient: useCallback(() => {
      const { loop } = setup();
      if (!loop.paused) { loop.pause(); setAmbient(false); return; }
      if (silent.current) setMuted(false);
      loop.play().then(() => setAmbient(true), () => setBlocked(true));
    }, [setup, setMuted]),
  };
}
