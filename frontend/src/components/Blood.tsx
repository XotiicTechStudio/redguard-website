import { motion } from "framer-motion";
import { memo, type CSSProperties } from "react";

const at = (file: string) => `/assets/blood/${file}.webp`;
/** Where each drip leaves the splatter, in percent of it (measured on the original TextureLabs file). */
const DRIPS = {
  1: { left: 45.07, width: 3.73, top: 71.9 },
  2: { left: 48.96, width: 3.43, top: 75.7 },
  3: { left: 60.9, width: 4.63, top: 74 },
} as const;

interface Splat { left: string; width: string; rise: number; flip?: boolean; turn?: number; delay: number; drips: { n: 1 | 2 | 3; time: number; wait: number }[]; dim?: boolean; className?: string }
// `rise` is how much of the splatter hides above the edge, in percent of its own height.
const SPLATS: Splat[] = [
  { left: "-14%", width: "max(62vw, 640px)", rise: 54, delay: 0.5, drips: [{ n: 1, time: 3.4, wait: 1 }, { n: 2, time: 2.2, wait: 1.7 }, { n: 3, time: 4.6, wait: 0.8 }] },
  { left: "52%", width: "max(58vw, 600px)", rise: 57, flip: true, delay: 0.75, drips: [{ n: 1, time: 4.1, wait: 1.5 }, { n: 2, time: 2.4, wait: 2.6 }, { n: 3, time: 5.2, wait: 1.1 }] },
  { left: "25%", width: "max(46vw, 460px)", rise: 70, delay: 0.95, dim: true, drips: [{ n: 2, time: 2.6, wait: 2.2 }, { n: 1, time: 3.9, wait: 2.6 }, { n: 3, time: 5.6, wait: 1.9 }], className: "max-sm:hidden" },
  { left: "-30%", width: "max(44vw, 420px)", rise: 64, flip: true, delay: 1.1, dim: true, drips: [{ n: 1, time: 3.6, wait: 2.4 }, { n: 2, time: 2.8, wait: 3 }, { n: 3, time: 4.8, wait: 2 }] },
  { left: "80%", width: "max(40vw, 420px)", rise: 68, delay: 1.2, dim: true, drips: [{ n: 1, time: 4.4, wait: 1.7 }, { n: 3, time: 5, wait: 2.1 }, { n: 2, time: 2.9, wait: 2.4 }], className: "max-sm:hidden" },
];
const DROPS = [{ left: "13.5%", size: 13, every: 11, wait: 6 }, { left: "37%", size: 9, every: 15, wait: 10 }, { left: "71.5%", size: 12, every: 13, wait: 8 }, { left: "90%", size: 8, every: 17, wait: 13 }];

function SplatView({ splat }: { splat: Splat }) {
  const mask: CSSProperties = { maskImage: `url(${at("body-800")})`, maskSize: "100% 100%", WebkitMaskImage: `url(${at("body-800")})`, WebkitMaskSize: "100% 100%" };
  return (
    <motion.div className={`absolute ${splat.className ?? ""}`} style={{ left: splat.left, width: splat.width, top: 0, aspectRatio: "670 / 470", opacity: splat.dim ? 0.8 : 1 }}
      initial={{ y: "-100%" }} animate={{ y: `-${splat.rise}%` }} transition={{ delay: splat.delay, duration: 1.5, ease: [0.2, 0.75, 0.2, 1] }}>
      <div className="absolute inset-0" style={{ transform: splat.flip ? "scaleX(-1)" : undefined }}>
        {splat.drips.map(({ n, time, wait }) => {
          const d = DRIPS[n];
          return (
            // The window starts where the drip leaves the splatter. The whole drip, bead first, slides into it.
            <div key={n} className="absolute overflow-hidden" style={{ left: `${d.left}%`, width: `${d.width}%`, top: `${d.top}%`, height: "90vh" }}>
              <motion.div initial={{ y: "-101%" }} animate={{ y: "0%" }} transition={{ delay: splat.delay + wait, duration: time, ease: [0.3, 0.1, 0.25, 1] }}>
                <img src={at(`drip-${n}`)} alt="" draggable={false} className="block w-full" style={{ animation: `creep ${9 + time}s ease-in-out ${splat.delay + wait + time}s infinite` }} />
              </motion.div>
            </div>
          );
        })}
        <img src={at("body-1500")} srcSet={`${at("body-800")} 800w, ${at("body-1500")} 1500w`} sizes="(max-width: 700px) 640px, 62vw" alt="" draggable={false} className="absolute inset-0 size-full [mask-image:linear-gradient(#000_86%,transparent)]" />
        {/* A wet shine that travels over the blood only, because the blood itself is the mask. */}
        <div className="only-motion absolute inset-0 mix-blend-screen" style={{ ...mask, backgroundImage: "linear-gradient(115deg, transparent 38%, rgb(255 120 130 / .42) 49%, rgb(255 235 235 / .5) 50.5%, rgb(255 120 130 / .3) 53%, transparent 64%)",
          backgroundSize: "260% 260%", animation: `wet ${13 + splat.delay * 4}s ease-in-out infinite` }} />
      </div>
    </motion.div>
  );
}

/** Blood along the upper edge, made only from TextureLabs InkPaint 347. */
export const Blood = memo(function Blood() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-dvh min-h-[640px] select-none overflow-hidden [mask-image:linear-gradient(#000_72%,transparent)]">
      {SPLATS.map((s, i) => <SplatView key={i} splat={s} />)}
      {DROPS.map((d, i) => <img key={i} src={at("drop")} alt="" className="only-motion absolute top-[6vh] opacity-0" style={{ left: d.left, width: d.size, animation: `drip-fall ${d.every}s cubic-bezier(.6,0,.9,.5) ${d.wait}s infinite` }} />)}
    </div>
  );
});

/** One short drip for cards and edges. */
export function SmallDrip({ left, width = 12, n = 2, delay = 0 }: { left: string; width?: number; n?: 1 | 2 | 3; delay?: number }) {
  return <span aria-hidden className="pointer-events-none absolute top-0 z-10 block overflow-hidden" style={{ left, width, height: width * 12 }}>
    <motion.img src={at(`drip-${n}`)} alt="" className="block w-full" initial={{ y: "-100%" }} whileInView={{ y: "-18%" }} viewport={{ once: true }} transition={{ duration: 2.4, delay, ease: [0.3, 0.1, 0.25, 1] }} />
  </span>;
}
