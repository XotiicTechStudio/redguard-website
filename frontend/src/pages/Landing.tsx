import { AnimatePresence, motion } from "framer-motion";
import { Play, RotateCcw, Square, Volume2, VolumeX, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Blood } from "../components/Blood";
import { Mascot } from "../components/Mascot";
import { usePublicLive } from "../lib/live";
import { SAVED_LINES, headline, saveWho, savedWho, type Who } from "../lib/visitor";
import { useVoice, type Clip, type Voice } from "../lib/voice";
import { ReviewForm, Reviews } from "../reviews/Reviews";
import { Gate } from "./Gate";
import { Wall } from "./Wall";

const REVEAL = { backgroundColor: ["#080506", "#4d0009", "#080506"] }, REVEAL_TIME = { duration: 2.4, times: [0, 0.35, 1] };
const POKES: Clip[] = ["line-1", "line-2", "laugh", "line-3"];

function Taunt() {
  const [index, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((i) => (i + 1) % SAVED_LINES.length), 4200); return () => clearInterval(t); }, []);
  return <div className="relative min-h-[2.6em] font-creep text-[clamp(1.4rem,3vw,2rem)] leading-tight text-hot sm:min-h-[1.4em]">
    <AnimatePresence mode="wait"><motion.p key={index} className="m-0" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35 }}>{SAVED_LINES[index]}</motion.p></AnimatePresence>
  </div>;
}

function Sound({ voice, who }: { voice: Voice; who: Who }) {
  const control = "inline-flex min-h-10 items-center gap-2 rounded-md px-3 font-medium text-mute transition-colors hover:bg-raised hover:text-bone aria-pressed:text-bone";
  return <div role="group" aria-label="Sound" className="inline-flex flex-wrap items-center rounded-md border border-line bg-ink/75">
    {voice.speaking ? <button type="button" className={control} onClick={voice.stop}><Square size={15} aria-hidden />Stop</button>
      : <button type="button" className={control} onClick={() => { voice.setMuted(false); voice.welcome(who); }}><Play size={15} aria-hidden />Play voice</button>}
    <button type="button" className={control} disabled={voice.muted} onClick={voice.replay}><RotateCcw size={15} aria-hidden />Replay</button>
    <button type="button" className={control} aria-pressed={voice.muted} onClick={() => voice.setMuted(!voice.muted)}>{voice.muted ? <VolumeX size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}{voice.muted ? "Unmute" : "Mute"}</button>
    <button type="button" className={control} aria-pressed={voice.ambient} onClick={voice.toggleAmbient}><Waves size={15} aria-hidden />{voice.ambient ? "Stop the hum" : "Creepy hum"}</button>
    {voice.blocked && <span role="status" className="px-3 text-mute">Your browser blocked the sound. Press play.</span>}
  </div>;
}

function Privacy() {
  return <section id="privacy" aria-labelledby="privacy-title" className="border-t border-line bg-pit">
    <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-6 px-5 py-16 sm:px-8 md:grid-cols-[14rem_1fr]">
      <h2 id="privacy-title" className="m-0 text-lg font-semibold">What we keep about you</h2>
      <dl className="m-0 grid max-w-2xl gap-5 [&_dd]:m-0 [&_dd]:text-mute [&_dt]:mb-1 [&_dt]:font-semibold">
        <div><dt>Boy or girl</dt><dd>Nothing. Your answer only changes the text and the voice. It stays in this browser tab and is never sent to us.</dd></div>
        <div><dt>Reviews</dt><dd>The name and text you type. They appear here only after someone approved them.</dd></div>
        <div><dt>Security</dt><dd>To stop spam and break-in attempts, your IP address is turned into a scrambled code. The address itself isn't stored, only the site's owner can see the code, and it's deleted after 14 days.</dd></div>
        <div><dt>Naughty List</dt><dd>A server's name, icon, date, reason and invite link, only when its owner agreed. Member names, messages and IDs are never shown. Message us on Discord to have an entry removed.</dd></div>
        <div><dt>Tracking</dt><dd>No ads, no analytics and no tracking cookies. Only administrators who sign in get a cookie.</dd></div>
      </dl>
    </div>
  </section>;
}

export default function Landing() {
  const [who, setWho] = useState<Who | null>(savedWho);
  const [reviewing, setReviewing] = useState(false), [poke, setPoke] = useState(0);
  const voice = useVoice();
  usePublicLive();
  useEffect(() => { document.title = who ? "You've been naughty" : "REDGUARD"; }, [who]);

  const answer = (choice: Who) => { saveWho(choice); setWho(choice); voice.effect("sting"); window.setTimeout(() => voice.welcome(choice), 1900); };
  const again = () => { voice.stop(); saveWho(null); setWho(null); window.scrollTo(0, 0); };
  const show = (delay: number) => ({ initial: { opacity: 0, y: 22 }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.8, ease: [0.2, 0.7, 0.2, 1] as const } });

  return <>
    <AnimatePresence>{!who && <Gate key="gate" voice={voice} onAnswer={answer} />}</AnimatePresence>
    {who && <motion.div initial={{ backgroundColor: "#080506" }} animate={REVEAL} transition={REVEAL_TIME} className="overflow-x-clip">
      <main>
        <section className="scan relative isolate flex min-h-dvh items-end overflow-hidden lg:items-center">
          <Blood />
          <div className="relative z-10 mx-auto grid w-full max-w-7xl items-end gap-x-10 gap-y-6 px-5 pb-12 pt-[34vh] sm:px-8 lg:grid-cols-[1.55fr_1fr] lg:items-center lg:pb-10 lg:pt-[26vh]">
            <div className="min-w-0">
              <motion.h1 {...show(2.1)} className="m-0 font-horror text-[clamp(1.3rem,3.7vw,3.3rem)] font-normal uppercase leading-[1.42] [text-shadow:0_2px_0_#080506,0_0_26px_#080506,0_0_6px_#080506]"
                style={{ animation: "flicker 9s linear 5s infinite" }}>{headline(who)}</motion.h1>
              <motion.div {...show(2.7)} className="mt-6 [text-shadow:0_0_12px_#080506]">
                <p className="m-0 text-[clamp(1.1rem,2vw,1.4rem)] font-medium">Well, well, well... look who ended up here.</p>
                <p className="m-0 mt-1 text-mute sm:text-lg">Don't worry. We're only laughing a little.</p>
              </motion.div>
              <motion.div {...show(3.2)} className="mt-6"><Taunt /></motion.div>
              <motion.div {...show(4.2)} className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
                <motion.button type="button" onClick={() => setReviewing(true)} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="min-h-14 rounded-md border border-hot bg-blood px-7 font-creep text-2xl tracking-wide text-white hover:bg-hot">LEAVE A REVIEW</motion.button>
                <a href="#wall" className="font-semibold text-bone underline decoration-blood decoration-2 underline-offset-[6px] hover:text-hot">See who else got caught</a>
              </motion.div>
              <motion.div {...show(4.5)} className="mt-8"><Sound voice={voice} who={who} /></motion.div>
            </div>
            <motion.div initial={{ opacity: 0, y: 160, rotate: 10 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: 3.5, type: "spring", stiffness: 70, damping: 11 }} className="max-lg:order-first max-lg:mx-auto max-lg:w-[min(52vw,230px)]">
              <Mascot level={voice.level} className="mx-auto w-full max-w-[400px]" onPoke={() => { voice.say(POKES[poke % POKES.length]); setPoke(poke + 1); }} />
            </motion.div>
          </div>
        </section>
        <Wall />
        <Reviews onWrite={() => setReviewing(true)} />
      </main>
      <Privacy />
      <footer className="border-t border-line"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-6 text-mute sm:px-8">
        <button type="button" onClick={again} className="min-h-9 underline decoration-line-strong underline-offset-4 hover:text-bone">I lied about the first question</button>
        <Link to="/login" className="inline-flex min-h-9 items-center hover:text-bone">Staff entrance</Link>
      </div></footer>
      <ReviewForm open={reviewing} onClose={() => setReviewing(false)} voice={voice} />
    </motion.div>}
  </>;
}
