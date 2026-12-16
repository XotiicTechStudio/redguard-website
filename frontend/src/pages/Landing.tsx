import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Flashlight, FlashlightOff } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Blood } from "../components/Blood";
import { EditBar } from "../components/EditBar";
import { Mascot } from "../components/Mascot";
import { api } from "../lib/api";
import { usePublicLive } from "../lib/live";
import { T, useSite } from "../lib/site";
import { HEADLINES, saveWho, savedWho, type Who } from "../lib/visitor";
import { useVoice } from "../lib/voice";
import { ReviewForm, Reviews } from "../reviews/Reviews";
import { Gate } from "./Gate";
import { Darkness, Peeker, Stains, useClingyTab, useStains } from "./Haunting";
import { Playroom } from "./Playroom";
import { Wall, type WallData } from "./Wall";

const REVEAL = { opacity: [0, 0.85, 0] }, REVEAL_TIME = { duration: 2.4, times: [0, 0.35, 1] };

export default function Landing() {
  const [who, setWho] = useState<Who | null>(savedWho), [reviewing, setReviewing] = useState(false), [dark, setDark] = useState(false);
  const [params] = useSearchParams(), { site, editing } = useSite();
  const wall = useQuery({ queryKey: ["public-wall"], queryFn: () => api<WallData>("/api/public/wall") });
  const custom = useMemo(() => Object.entries(site.texts).filter(([k, v]) => k.startsWith("jester.") && v).map(([, v]) => v), [site.texts]);
  const voice = useVoice({ entries: wall.data?.entries ?? [], listLoaded: !!wall.data, custom });
  const { stains, add } = useStains();
  usePublicLive();
  const haunted = !!who && !editing && !params.has("edit");
  useClingyTab(haunted, who ? "You've been naughty" : "REDGUARD", voice);

  const [greeted, setGreeted] = useState(false);
  if (who && !greeted) { setGreeted(true); if (haunted) queueMicrotask(() => voice.start(who)); }       // a visitor who already answered in this tab
  const answer = (choice: Who) => { saveWho(choice); setGreeted(true); setWho(choice); voice.effect("sting"); window.setTimeout(() => voice.start(choice), 1900); };
  const again = () => { voice.stop(); saveWho(null); setWho(null); setGreeted(false); setDark(false); window.scrollTo(0, 0); };
  const show = (delay: number) => ({ initial: { opacity: 0, y: 22 }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.8, ease: [0.2, 0.7, 0.2, 1] as const } });

  return <>
    <AnimatePresence>{!who && <Gate key="gate" voice={voice} onAnswer={answer} />}</AnimatePresence>
    {who && <div className="overflow-x-clip bg-ink">
      <main>
        <section onClick={add} className="scan relative isolate flex min-h-dvh items-end overflow-hidden lg:items-center">
          <motion.div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[#4d0009]" initial={{ opacity: 0 }} animate={REVEAL} transition={REVEAL_TIME} />
          <Blood /><Stains stains={stains} />
          <div className="relative z-10 mx-auto grid w-full max-w-7xl items-end gap-x-10 gap-y-6 px-5 pb-12 pt-[26vh] sm:px-8 lg:grid-cols-[1.3fr_1fr] lg:items-center lg:pb-10 lg:pt-[26vh]">
            <div className="min-w-0">
              <motion.h1 {...show(2.1)} className="m-0 font-horror text-[clamp(1.3rem,3.7vw,3.3rem)] font-normal uppercase leading-[1.42] [text-shadow:0_2px_0_#080506,0_0_26px_#080506,0_0_6px_#080506]"
                style={{ animation: "flicker 9s linear 5s infinite" }}><T>{HEADLINES[who]}</T></motion.h1>
              <motion.div {...show(2.7)} className="mt-6 [text-shadow:0_0_12px_#080506]">
                <p className="m-0 text-[clamp(1.1rem,2vw,1.4rem)] font-medium"><T>Well, well, well... look who ended up here.</T></p>
                <p className="m-0 mt-1 text-mute sm:text-lg"><T>Don't worry. We're only laughing a little.</T></p>
              </motion.div>
              <motion.div {...show(3.2)} className="mt-6 min-h-[5.2em] font-creep text-[clamp(1.4rem,3vw,2rem)] leading-tight text-hot sm:min-h-[2.6em]">
                <AnimatePresence mode="wait">{voice.line && <motion.p key={voice.line} className="m-0 max-w-2xl" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>{voice.line}</motion.p>}</AnimatePresence>
              </motion.div>
              <motion.div {...show(4.2)} className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
                <motion.button type="button" onClick={() => setReviewing(true)} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="min-h-14 rounded-md border border-hot bg-blood px-7 font-creep text-2xl tracking-wide text-white hover:bg-hot"><T>LEAVE A REVIEW</T></motion.button>
                <a href="#wall" className="font-semibold text-bone underline decoration-blood decoration-2 underline-offset-[6px] hover:text-hot"><T>See who else got caught</T></a>
                <a href="#playroom" className="font-semibold text-bone underline decoration-blood decoration-2 underline-offset-[6px] hover:text-hot"><T>Play with him</T></a>
              </motion.div>
            </div>
            <motion.div initial={{ opacity: 0, y: 160, rotate: 10 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: 3.5, type: "spring", stiffness: 70, damping: 14 }} className="max-lg:order-first max-lg:mx-auto max-lg:w-[min(78vw,340px)]">
              <Mascot level={voice.level} className="mx-auto w-full max-w-[560px]" onPoke={voice.skip} />
            </motion.div>
          </div>
        </section>
        <Wall />
        <Playroom voice={voice} />
        <Reviews onWrite={() => setReviewing(true)} />
      </main>
      <footer className="border-t border-line"><div className="mx-auto max-w-6xl px-5 py-6 text-mute sm:px-8">
        <button type="button" onClick={again} className="min-h-9 underline decoration-line-strong underline-offset-4 hover:text-bone"><T>I lied about the first question</T></button>
      </div></footer>
      <button type="button" aria-pressed={dark} aria-label={dark ? "Turn the lights on" : "Turn the lights off"} title={dark ? "Turn the lights on" : "Turn the lights off"} onClick={() => { setDark(!dark); if (!dark) voice.interject("dark-2"); }}
        className="fixed bottom-4 right-4 z-40 grid size-11 place-items-center rounded-full border border-line-strong bg-ink text-mute hover:border-hot hover:text-bone">{dark ? <Flashlight size={18} /> : <FlashlightOff size={18} />}</button>
      <Darkness on={dark} voice={voice} active={haunted} /><Peeker voice={voice} active={haunted} />
      <ReviewForm open={reviewing} onClose={() => setReviewing(false)} voice={voice} />
    </div>}
    {params.has("edit") && <EditBar />}
  </>;
}
