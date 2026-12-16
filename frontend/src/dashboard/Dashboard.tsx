import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Activity as ActivityIcon, Bell, LayoutDashboard, KeyRound, LogOut, Menu, Palette, Pencil, Search, Server as ServerIcon, ShieldCheck, Skull, Star, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../authentication/Auth";
import { Avatar, Empty, IconButton, useToast } from "../components/ui";
import { api, errorText } from "../lib/api";
import { ago } from "../lib/format";
import { useAdminLive, useConnected } from "../lib/live";
import { T, brand, useSite } from "../lib/site";
import type { Overview as OverviewData, Server } from "../lib/types";
import { Moderation } from "../reviews/Moderation";
import { ServerPage } from "../server-management/ServerPage";
import { ChangePassword } from "./Account";
import { ActivityCenter } from "./ActivityCenter";
import { Look } from "./Look";
import { Overview } from "./Overview";
import { Owner } from "./Owner";
import { Servers } from "./Servers";
import { WallAdmin } from "./WallAdmin";

interface Notice { id: string; kind: string; title: string; detail: string; at: string | null; unread: boolean; link: string }

function Logo() {
  const { site } = useSite();
  return <Link to="/admin" className="flex items-center gap-3"><img src={brand(site, "logo")} alt="" width={36} height={36} className="size-9 rounded-md object-contain" /><span className="text-[17px] font-extrabold tracking-[-0.01em]"><T>REDGUARD</T></span></Link>;
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { me, can, signOut } = useAuth(), toast = useToast(), [password, setPassword] = useState(false);
  const { data } = useQuery({ queryKey: ["overview"], queryFn: () => api<OverviewData>("/api/overview") });
  const connected = useConnected();
  const items: [string, string, ReactNode, boolean][] = [
    ["/admin", "Overview", <LayoutDashboard size={17} />, true], ["/admin/servers", "Servers", <ServerIcon size={17} />, true],
    ["/admin/activity", "Activity Center", <ActivityIcon size={17} />, can("logs.view")], ["/admin/reviews", "Reviews", <Star size={17} />, can("reviews.moderate")],
    ["/admin/wall", "Naughty List", <Skull size={17} />, can("wall.manage")], ["/admin/owner", "Owner area", <ShieldCheck size={17} />, me.is_owner], ["/admin/look", "Look and names", <Palette size={17} />, me.is_owner],
  ];
  const bot = data?.bot;
  return <div className="flex h-full flex-col">
    <div className="flex h-14 items-center px-4"><Logo /></div>
    <nav aria-label="Main" className="grid gap-0.5 px-2 py-3">
      {items.filter((i) => i[3]).map(([to, label, icon]) => (
        <NavLink key={to} to={to} end={to === "/admin"} onClick={onNavigate} className={({ isActive }) => `relative flex min-h-10 items-center gap-3 rounded-md px-3 font-medium transition-colors ${isActive ? "bg-raised text-bone" : "text-mute hover:text-bone"}`}>
          {({ isActive }) => <>{isActive && <span aria-hidden className="absolute -left-2 top-0 h-full w-[3px] bg-hot after:absolute after:-bottom-1 after:left-0 after:size-[3px] after:rounded-b-full after:bg-hot" />}{icon}<T>{label}</T></>}
        </NavLink>))}
    </nav>
    <div className="mt-auto grid gap-3 border-t border-line p-4">
      <div className="flex items-center gap-2.5" title={connected ? "Live updates are on" : "Reconnecting to live updates"}>
        <span aria-hidden className={`size-2 rounded-full ${bot?.online ? "animate-pulse-dot bg-good" : "bg-hot"}`} />
        <span className="min-w-0"><span className="block font-medium">{!bot ? "Checking the bot" : bot.online ? "Bot online" : "Bot offline"}</span>
          <span className="block truncate text-[12px] text-mute">{!connected ? "Live updates reconnecting" : bot?.online ? `${bot.latency_ms ?? "?"} ms to Discord` : `Last seen ${ago(bot?.last_seen_at)}`}</span></span>
      </div>
      <div className="flex items-center gap-2.5"><Avatar src={me.avatar_url} name={me.username} size={32} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{me.username}</span><span className="block text-[12px] text-mute">{me.is_owner ? "Owner" : "Administrator"}</span></span>
        <IconButton label="Change password" onClick={() => setPassword(true)}><KeyRound size={16} /></IconButton><IconButton label="Sign out" onClick={() => signOut().catch((e) => toast(errorText(e), "bad"))}><LogOut size={16} /></IconButton></div>
    </div><ChangePassword open={password} onClose={() => setPassword(false)} />
  </div>;
}

function GlobalSearch() {
  const [text, setText] = useState(""), [open, setOpen] = useState(false), [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null), navigate = useNavigate(), { can } = useAuth();
  const { data: servers = [] } = useQuery({ queryKey: ["servers"], queryFn: () => api<Server[]>("/api/servers") });
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === "k") { e.preventDefault(); input.current?.focus(); } };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, []);
  const q = text.trim().toLowerCase();
  const hits = !q ? [] : [
    ...servers.filter((s) => s.name.toLowerCase().includes(q) || s.id.includes(q)).slice(0, 6).map((s) => ({ key: s.id, to: `/admin/servers/${s.id}`, label: s.name, detail: "Server", server: s })),
    ...(can("logs.view") ? [{ key: "log", to: `/admin/activity?q=${encodeURIComponent(text.trim())}`, label: `Search activity for “${text.trim()}”`, detail: "", server: null }] : []),
  ];
  const go = (to: string) => { navigate(to); setText(""); setOpen(false); input.current?.blur(); };
  return <div className="relative w-full max-w-md" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
    <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
    <input ref={input} type="search" role="combobox" aria-expanded={open && hits.length > 0} aria-controls="search-hits" aria-label="Search servers and activity" placeholder="Search servers and activity" className="field pl-9" value={text}
      onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); setIndex(0); }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(hits.length - 1, i + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
        else if (e.key === "Enter" && hits[index]) go(hits[index].to); else if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
      }} />
    {open && hits.length > 0 && <ul id="search-hits" role="listbox" className="absolute inset-x-0 top-full z-30 m-0 mt-1 list-none rounded-md border border-line-strong bg-panel p-1 shadow-2xl">
      {hits.map((h, i) => <li key={h.key} role="option" aria-selected={i === index}><button tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setIndex(i)} onClick={() => go(h.to)}
        className={`flex min-h-10 w-full items-center gap-3 rounded-sm px-2 text-left ${i === index ? "bg-raised" : ""}`}>{h.server ? <Avatar src={h.server.icon_url} name={h.server.name} size={26} /> : <ActivityIcon size={16} className="mx-1 text-mute" />}
        <span className="min-w-0 flex-1 truncate">{h.label}</span><span className="text-[12px] text-mute">{h.detail}</span></button></li>)}
    </ul>}
  </div>;
}

function Notifications() {
  const [open, setOpen] = useState(false), client = useQueryClient(), box = useRef<HTMLDivElement>(null);
  const { data } = useQuery({ queryKey: ["notifications"], queryFn: () => api<{ items: Notice[]; unread: number }>("/api/notifications") });
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  const toggle = async () => {
    setOpen(!open);
    if (!open && data?.unread) { await api("/api/notifications/seen", { method: "POST" }).catch(() => {}); }
    if (open) void client.invalidateQueries({ queryKey: ["notifications"] });
  };
  return <div ref={box} className="relative">
    <IconButton label={`Notifications${data?.unread ? `, ${data.unread} new` : ""}`} aria-expanded={open} onClick={toggle}><span className="relative"><Bell size={18} />
      {!!data?.unread && !open && <span className="num absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-hot px-1 text-[10px] font-bold text-white">{data.unread}</span>}</span></IconButton>
    <AnimatePresence>{open && <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="absolute right-0 top-full z-30 mt-2 max-h-[70dvh] w-[min(24rem,calc(100vw-24px))] overflow-y-auto rounded-md border border-line-strong bg-panel shadow-2xl max-sm:fixed max-sm:right-3 max-sm:top-14">
      {data?.items.length ? <ul className="m-0 list-none divide-y divide-line p-0">{data.items.map((n) => <li key={n.id}><Link to={n.link} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-raised">
        <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${n.unread ? "bg-hot" : "bg-line-strong"}`} /><span className="min-w-0"><span className="block font-medium">{n.title}</span>
          {n.detail && <span className="line-clamp-2 block text-mute">{n.detail}</span>}<span className="block text-[12px] text-mute">{ago(n.at)}</span></span></Link></li>)}</ul>
        : <Empty title="Nothing needs your attention" />}
    </motion.div>}</AnimatePresence>
  </div>;
}

export default function Dashboard() {
  const [menu, setMenu] = useState(false), location = useLocation(), { can, me } = useAuth(), { editing, setEditing } = useSite();
  useAdminLive();
  useEffect(() => () => setEditing(false), [setEditing]);
  useEffect(() => { document.title = "REDGUARD"; }, []);
  useEffect(() => setMenu(false), [location.pathname]);
  const no = <Empty title="You don't have access to this page">Ask the owner if you need it.</Empty>;
  return <div className="min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
    <aside className="sticky top-0 hidden h-dvh border-r border-line bg-pit lg:block"><Sidebar /></aside>
    <AnimatePresence>{menu && <motion.div key="menu" className="fixed inset-0 z-40 bg-ink/80 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMenu(false)}>
      <motion.aside initial={{ x: -260 }} animate={{ x: 0 }} exit={{ x: -260 }} transition={{ type: "tween", duration: 0.2 }} onClick={(e) => e.stopPropagation()} className="h-full w-[260px] border-r border-line bg-pit">
        <IconButton label="Close menu" className="absolute right-2 top-2.5" onClick={() => setMenu(false)}><X size={18} /></IconButton><Sidebar onNavigate={() => setMenu(false)} /></motion.aside></motion.div>}</AnimatePresence>
    <div className="min-w-0">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-ink px-3 sm:px-6"><IconButton label="Open menu" className="lg:hidden" onClick={() => setMenu(true)}><Menu size={20} /></IconButton><GlobalSearch /><div className="ml-auto flex items-center gap-1">{me.is_owner && <IconButton label={editing ? "Stop editing names" : "Edit names on this page"} aria-pressed={editing} className={editing ? "bg-blood text-white" : ""} onClick={() => setEditing(!editing)}><Pencil size={16} /></IconButton>}<Notifications /></div></header>
      <main className="mx-auto w-full max-w-[1400px] p-4 sm:p-6">
        <Routes>
          <Route index element={<Overview />} />
          <Route path="servers" element={<Servers />} />
          <Route path="servers/:id/:tab?" element={<ServerPage />} />
          <Route path="activity" element={can("logs.view") ? <ActivityCenter /> : no} />
          <Route path="reviews" element={can("reviews.moderate") ? <Moderation /> : no} />
          <Route path="wall" element={can("wall.manage") ? <WallAdmin /> : no} />
          <Route path="look" element={me.is_owner ? <Look /> : no} />
          <Route path="owner/:tab?" element={me.is_owner ? <Owner /> : no} />
          <Route path="*" element={<Empty title="This page doesn't exist"><Link to="/admin" className="underline">Back to the overview</Link></Empty>} />
        </Routes>
      </main>
    </div>
  </div>;
}
