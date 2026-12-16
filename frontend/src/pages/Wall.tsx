import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { SmallDrip } from "../components/Blood";
import { Avatar, ErrorBox, Skeleton } from "../components/ui";
import { api, errorText } from "../lib/api";
import { count, dateOnly } from "../lib/format";
import { T } from "../lib/site";
import type { WallEntry } from "../lib/types";

export interface WallData { entries: WallEntry[]; statistics: { on_wall: number; ever_participated: number; since: string | null } }

function Card({ entry, index }: { entry: WallEntry; index: number }) {
  return (
    <motion.li layout initial={{ opacity: 0, y: 40, rotate: index % 2 ? 1.5 : -1.5 }} whileInView={{ opacity: 1, y: 0, rotate: 0 }} viewport={{ once: true, margin: "-60px" }}
      transition={{ type: "spring", stiffness: 120, damping: 17, delay: (index % 3) * 0.08 }} whileHover={{ y: -6, rotate: index % 2 ? 0.6 : -0.6 }}
      className="relative flex flex-col overflow-hidden rounded-md bg-pit" style={{ animation: `edge-glow ${5 + (index % 3)}s ease-in-out infinite` }}>
      <SmallDrip left="12%" width={11} n={2} delay={0.3} /><SmallDrip left="79%" width={15} n={1} delay={0.55} /><SmallDrip left="88%" width={9} n={2} delay={0.8} />
      {entry.image_url && <img src={entry.image_url} alt="" loading="lazy" className="aspect-video w-full object-cover" />}
      <div className="flex flex-1 flex-col gap-4 p-6 pt-10">
        <div className="flex items-center gap-3">
          <Avatar src={entry.icon_url} name={entry.server_name} size={52} />
          <div className="min-w-0"><h3 className="m-0 truncate text-[17px] font-semibold">{entry.server_name}</h3><time dateTime={entry.event_at} className="text-mute">Caught on {dateOnly(entry.event_at)}</time></div>
        </div>
        <p className="m-0 flex-1 font-creep text-[1.6rem] leading-tight">{entry.reason}</p>
        {entry.invite_url && <a href={entry.invite_url} target="_blank" rel="noopener noreferrer" className="self-start border-b border-hot font-semibold text-bone hover:text-hot"><T>Join them</T></a>}
      </div>
    </motion.li>
  );
}

export function Wall() {
  const { data, error, refetch } = useQuery({ queryKey: ["public-wall"], queryFn: () => api<WallData>("/api/public/wall") });
  const stats = data?.statistics;
  return (
    <section id="wall" aria-labelledby="wall-title" className="relative border-t border-line bg-pit">
      <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <h2 id="wall-title" className="m-0 max-w-4xl font-horror text-[clamp(1.5rem,4.4vw,3.2rem)] font-normal leading-[1.35]"><T>Who else got caught?</T></h2>
        <p className="mb-12 mt-4 max-w-xl text-lg text-mute"><T>You're not the only one... take a look at who's been naughty.</T></p>
        {error ? <ErrorBox text={errorText(error)} onRetry={() => refetch()} />
          : !data ? <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-60" />)}</div>
          : data.entries.length ? <ul className="m-0 grid list-none gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">{data.entries.map((e, i) => <Card key={e.id} entry={e} index={i} />)}</ul>
          : <p className="m-0 border-l-2 border-blood py-2 pl-5 font-creep text-3xl"><T>Nobody has been caught yet. Suspicious.</T></p>}
        <div className="mt-20 flex flex-wrap items-end justify-between gap-8">
          <div><p className="m-0 font-creep text-[clamp(2.4rem,7vw,4.5rem)] leading-none text-hot"><T>The Naughty List</T></p><p className="m-0 mt-3 text-lg text-mute"><T>Don't worry. There's always room for one more.</T></p></div>
          {stats && stats.ever_participated > 0 && <dl className="m-0 flex gap-10">
            <div><dt className="text-mute"><T>On the list now</T></dt><dd className="num m-0 text-3xl font-semibold">{count(stats.on_wall)}</dd></div>
            <div><dt className="text-mute"><T>Ever listed</T></dt><dd className="num m-0 text-3xl font-semibold">{count(stats.ever_participated)}</dd></div>
          </dl>}
        </div>
        <p className="mb-0 mt-10 max-w-2xl text-mute"><T>Servers are only listed when their owner agreed to it. Want your server taken off? Message us on Discord and it's gone.</T></p>
      </div>
    </section>
  );
}
