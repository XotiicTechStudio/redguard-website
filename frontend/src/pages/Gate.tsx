import { motion } from "framer-motion";
import { Volume2, VolumeX } from "lucide-react";
import { T } from "../lib/site";
import type { Voice } from "../lib/voice";
import type { Who } from "../lib/visitor";

const CHOICES: { who: Who; label: string }[] = [{ who: "boy", label: "Boy" }, { who: "girl", label: "Girl" }];

/** Asked before anything else appears. The click also lets the browser play the welcome. */
export function Gate({ voice, onAnswer }: { voice: Voice; onAnswer: (who: Who) => void }) {
  return (
    <motion.main className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-ink p-6" exit={{ opacity: 0 }} transition={{ duration: 0.5 }}>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1, delay: 0.2 }} className="w-full max-w-xl">
        <p className="m-0 text-mute"><T>One question before we let you in.</T></p>
        <h1 className="mb-8 mt-3 font-creep text-[clamp(2.6rem,9vw,4.75rem)] font-normal leading-[0.98]"><T>Are you a boy or a girl?</T></h1>
        <div className="grid grid-cols-2 gap-3">
          {CHOICES.map((c) => (
            <button key={c.who} type="button" onClick={() => onAnswer(c.who)}
              className="group relative overflow-hidden rounded-md border border-line-strong bg-pit py-7 font-creep text-4xl transition-colors hover:border-hot sm:py-9 sm:text-5xl">
              <span aria-hidden className="absolute inset-x-0 top-0 h-full origin-top scale-y-0 bg-crimson transition-transform duration-500 ease-out group-hover:scale-y-100 group-focus-visible:scale-y-100" />
              <span className="relative"><T>{c.label}</T></span>
            </button>
          ))}
        </div>
        <div className="mt-5 flex justify-end">
          <button type="button" aria-pressed={!voice.muted} onClick={() => voice.setMuted(!voice.muted)} className="inline-flex min-h-9 items-center gap-2 text-mute hover:text-bone">
            {voice.muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}{voice.muted ? "Sound is off" : "Sound is on"}
          </button>
        </div>
        <p className="mb-0 mt-10 border-t border-line pt-4 text-[12px] text-mute"><T>Your answer only changes what the page says. It stays in this browser tab and is never sent to us.</T></p>
      </motion.div>
    </motion.main>
  );
}
