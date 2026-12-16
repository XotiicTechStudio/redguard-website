import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { useAuth } from "../authentication/Auth";
import { Counter, Empty, ErrorBox, Panel, Skeleton, StatusMark } from "../components/ui";
import { api, errorText } from "../lib/api";
import { actionName, ago, dateTime, uptime } from "../lib/format";
import { useConnected, useNow } from "../lib/live";
import type { Activity, Overview as Data, Server } from "../lib/types";
import { ServerCard } from "./Servers";

function Stat({ label, children, note, index, tone }: { label: string; children: React.ReactNode; note?: string; index: number; tone?: string }) {
  return <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.035 }} className="min-w-0 bg-panel px-4 py-4">
    <dt className="truncate text-mute">{label}</dt><dd className={`m-0 mt-1 truncate text-[clamp(1.5rem,2.4vw,2.1rem)] font-semibold leading-tight tracking-tight ${tone ?? ""}`}>{children}</dd>{note && <dd className="m-0 mt-0.5 truncate text-[12px] text-mute">{note}</dd>}</motion.div>;
}

export function Feed({ items }: { items: Activity[] }) {
  return <ul className="m-0 list-none divide-y divide-line p-0">{items.map((a) => <motion.li key={a.operation_id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
    <Link to={`/admin/activity?operation=${a.operation_id}`} className="flex items-start gap-3 px-4 py-2.5 hover:bg-raised"><span className="w-[84px] shrink-0"><StatusMark status={a.status} /></span>
      <span className="min-w-0 flex-1"><span className="block truncate">{a.result ?? actionName(a.action_type)}</span><span className="block truncate text-[12px] text-mute">{[a.server_name_snapshot, a.administrator_name].filter(Boolean).join(", ") || "REDGUARD"}</span></span>
      <time dateTime={a.requested_at} title={dateTime(a.requested_at)} className="shrink-0 text-[12px] text-mute">{ago(a.requested_at)}</time></Link></motion.li>)}</ul>;
}

export function Overview() {
  const now = useNow(), { can } = useAuth(), live = useConnected();
  const { data, error, refetch } = useQuery({ queryKey: ["overview"], queryFn: () => api<Data>("/api/overview"), refetchInterval: 60_000 });
  const servers = useQuery({ queryKey: ["servers"], queryFn: () => api<Server[]>("/api/servers") });
  const recent = useQuery({ queryKey: ["activity", "recent"], queryFn: () => api<{ items: Activity[] }>("/api/activity?size=12"), enabled: can("logs.view") });
  const bot = data?.bot;
  return <div className="grid gap-5">
    <h1 className="sr-only">Overview</h1>
    <img src="/assets/brand/banner.webp" srcSet="/assets/brand/banner-900.webp 900w, /assets/brand/banner.webp 1600w" sizes="(max-width: 900px) 100vw, 1350px" alt="" className="h-28 w-full rounded-md border border-line object-cover sm:h-44" />
    {error && <ErrorBox text={errorText(error)} onRetry={() => refetch()} />}
    {!data ? !error && <Skeleton className="h-48" /> : <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 lg:grid-cols-5">
      <Stat index={0} label="Connected servers"><Counter value={data.connected_servers} /></Stat>
      <Stat index={1} label="Servers managed" note="With at least one change"><Counter value={data.managed_servers} /></Stat>
      <Stat index={2} label="Members"><Counter value={data.members} /></Stat>
      <Stat index={3} label="Channels"><Counter value={data.channels} /></Stat>
      <Stat index={4} label="Roles"><Counter value={data.roles} /></Stat>
      <Stat index={5} label="Messages sent"><Counter value={data.messages_sent} /></Stat>
      <Stat index={6} label="Successful operations"><Counter value={data.successful_operations} /></Stat>
      <Stat index={7} label="Bot uptime"><span className="num">{uptime(bot?.started_at ?? null, now)}</span></Stat>
      <Stat index={8} label="Discord latency">{bot?.latency_ms == null ? "–" : <><Counter value={bot.latency_ms} /> <span className="text-base font-medium text-mute">ms</span></>}</Stat>
      <div className="max-sm:hidden sm:max-lg:col-span-3 lg:contents"><Stat index={9} label="API status" tone={bot?.online ? "" : "text-hot"} note={live ? "Live updates on" : "Live updates reconnecting"}>{bot?.online ? "Online" : bot?.link ? "Discord offline" : "Bot offline"}</Stat></div>
    </dl>}
    <div className="grid items-start gap-5 xl:grid-cols-[1.5fr_1fr]">
      <section aria-labelledby="home-servers" className="min-w-0">
        <div className="mb-3 flex items-baseline justify-between"><h2 id="home-servers" className="m-0 text-[16px] font-semibold">Servers</h2><Link to="/admin/servers" className="text-mute underline decoration-line-strong underline-offset-4 hover:text-bone">See all</Link></div>
        {servers.error ? <ErrorBox text={errorText(servers.error)} onRetry={() => servers.refetch()} /> : !servers.data ? <Skeleton className="h-40" />
          : servers.data.length ? <div className="grid gap-3 sm:grid-cols-2">{servers.data.slice(0, 6).map((s) => <ServerCard key={s.id} server={s} />)}</div>
          : <div className="panel"><Empty title="No servers yet">Add the bot to a Discord server and it shows up here by itself.</Empty></div>}
      </section>
      {can("logs.view") && <Panel title="What just happened" flush action={<Link to="/admin/activity" className="text-mute underline decoration-line-strong underline-offset-4 hover:text-bone">Activity Center</Link>}>
        {recent.error ? <div className="p-4"><ErrorBox text={errorText(recent.error)} /></div> : !recent.data ? <Skeleton className="m-4 h-40" /> : recent.data.items.length ? <Feed items={recent.data.items} /> : <Empty title="Nothing has happened yet" />}</Panel>}
    </div>
  </div>;
}
