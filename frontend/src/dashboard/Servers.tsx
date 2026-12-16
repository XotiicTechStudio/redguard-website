import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar, Empty, ErrorBox, Skeleton } from "../components/ui";
import { api, errorText } from "../lib/api";
import { count } from "../lib/format";
import { T, Title } from "../lib/site";
import type { Server } from "../lib/types";

export function ServerCard({ server: s }: { server: Server }) {
  return <motion.article layout="position" whileHover={{ y: -2 }} className="panel transition-colors hover:border-blood">
    <Link to={`/admin/servers/${s.id}`} className="block p-4">
      <div className="flex items-center gap-3"><Avatar src={s.icon_url} name={s.name} size={46} /><div className="min-w-0 flex-1"><h3 className="m-0 truncate text-[15px] font-semibold">{s.name}</h3><p className="num m-0 truncate text-[12px] text-mute">{s.id}</p></div>
        <span className="inline-flex items-center gap-1.5 self-start text-[12px] text-mute"><i aria-hidden className={`size-2 rounded-full ${s.connected ? "bg-good" : "bg-hot"}`} />{s.connected ? "Connected" : "Bot left"}</span></div>
      <dl className="num m-0 mt-4 grid grid-cols-4 gap-2">{([["Members", s.member_count], ["Channels", s.channel_count], ["Roles", s.role_count], ["Operations", s.operations]] as const).map(([k, v]) =>
        <div key={k} className="min-w-0"><dt className="truncate text-[12px] text-mute"><T>{k}</T></dt><dd className="m-0 font-semibold">{count(v)}</dd></div>)}</dl>
    </Link>{s.connected && <Link to={`/admin/servers/${s.id}/auto`} className="block border-t border-line px-4 py-2.5 text-center font-semibold text-hot hover:bg-raised"><T>Auto setup</T></Link>}</motion.article>;
}

export function Servers() {
  const [q, setQ] = useState("");
  const { data, error, refetch } = useQuery({ queryKey: ["servers"], queryFn: () => api<Server[]>("/api/servers") });
  const shown = data?.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()) || s.id.includes(q.trim()));
  return <div className="grid gap-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><Title>Servers</Title>
      <div className="relative w-full sm:w-72"><Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" /><input type="search" aria-label="Filter servers" placeholder="Filter by name or ID" className="field pl-9" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
    {error ? <ErrorBox text={errorText(error)} onRetry={() => refetch()} /> : !shown ? <Skeleton className="h-40" />
      : shown.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shown.map((s) => <ServerCard key={s.id} server={s} />)}</div>
      : <div className="panel"><Empty title={q ? "No server matches that" : "No servers yet"}>{!q && "Add the bot to a Discord server and it shows up here by itself."}</Empty></div>}
  </div>;
}
