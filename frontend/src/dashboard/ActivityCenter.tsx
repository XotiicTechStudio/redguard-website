import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ChevronDown, Download, SlidersHorizontal } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../authentication/Auth";
import { DailyChart, Ranking } from "../components/Charts";
import { Button, Empty, ErrorBox, Field, Modal, Pager, Panel, Skeleton, StatusMark } from "../components/ui";
import { api, errorText } from "../lib/api";
import { actionName, ago, count, dateTime, duration } from "../lib/format";
import { useConnected } from "../lib/live";
import { T, Title } from "../lib/site";
import type { Activity, ActivityDetail, Statistics, Status } from "../lib/types";

interface Options { servers: { id: string; name: string }[]; administrators: { id: string; name: string | null }[]; actions: string[] }
const CATEGORIES: [string, string][] = [["", "Everything"], ["server", "Server"], ["channel", "Channels"], ["role", "Roles"], ["message", "Messages"], ["invitation", "Invitations"], ["backup", "Backups"],
  ["moderation", "Moderation"], ["administrator", "Administrators"], ["security", "Security"], ["bot", "Bot"], ["system", "System"]];
const STATUSES: [Status, string][] = [["completed", "Done"], ["failed", "Failed"], ["rejected", "Refused"], ["cancelled", "Cancelled"], ["running", "Running"], ["pending", "Waiting"]];
const KEYS = ["q", "server_id", "administrator_id", "action", "status", "category", "resource_id", "since", "until"] as const;

const Pair = ({ name, children }: { name: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-[12px] text-mute">{name}</dt><dd className="m-0 break-words">{children}</dd></div>;
function Json({ title, value }: { title: string; value: unknown }) {
  if (value == null) return null;
  return <div className="min-w-0"><h4 className="m-0 mb-1.5 text-[12px] font-medium text-mute">{title}</h4><pre className="m-0 max-h-72 overflow-auto rounded-md border border-line bg-ink p-3 text-[12px] leading-relaxed">{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre></div>;
}

export function OperationDetail({ id }: { id: string }) {
  const { data: d, error } = useQuery({ queryKey: ["operation", id], queryFn: () => api<ActivityDetail>(`/api/operations/${id}`) });
  if (error) return <ErrorBox text={errorText(error)} />;
  if (!d) return <Skeleton className="h-56" />;
  const confirmation = d.confirmation as { phrase?: string } | null;
  return <div className="grid gap-5">
    <div className="flex flex-wrap items-center gap-3"><StatusMark status={d.status} /><strong>{actionName(d.action_type)}</strong></div>
    {d.result && <p className="m-0 text-[16px]">{d.result}</p>}
    {d.error_message && <ErrorBox text={`${d.error_message}${d.error_code ? ` (${d.error_code})` : ""}`} />}
    <dl className="m-0 grid grid-cols-2 gap-4 sm:grid-cols-3">
      <Pair name="Server">{d.server_name_snapshot ?? "–"}</Pair><Pair name="Administrator">{d.administrator_name ?? "REDGUARD"}</Pair><Pair name="Resource">{d.target_resource_name ?? d.target_resource_id ?? "–"}</Pair>
      <Pair name="Requested">{dateTime(d.requested_at)}</Pair><Pair name="Started">{dateTime(d.started_at)}</Pair><Pair name="Finished">{dateTime(d.completed_at)}</Pair>
      <Pair name="Duration">{duration(d.duration_ms)}</Pair><Pair name="Quantity">{count(d.quantity)}</Pair><Pair name="Confirmation">{confirmation?.phrase ? `Typed "${confirmation.phrase}"` : "Not needed"}</Pair>
    </dl>
    <Pair name="Operation ID"><span className="num select-all">{d.operation_id}</span></Pair>
    <div className="grid gap-4 md:grid-cols-2"><Json title="Before" value={d.before_state} /><Json title="After" value={d.after_state} /></div><Json title="What was asked for" value={d.request_params} />
    {d.events.length > 0 && <div><h4 className="m-0 mb-2 text-[12px] font-medium text-mute">Reported by the bot</h4><ol className="m-0 list-none border-l border-line-strong p-0 pl-4">{d.events.map((e) => <li key={e.event_id} className="relative py-1.5 before:absolute before:-left-[19px] before:top-3.5 before:size-1.5 before:rounded-full before:bg-blood">
      <span className="mr-3 inline-block w-20"><StatusMark status={e.status as Status} /></span>{e.result ?? ""}<time className="ml-2 text-[12px] text-mute">{dateTime(e.occurred_at)}</time></li>)}</ol></div>}
  </div>;
}
export const OperationModal = ({ id, onClose }: { id: string | null; onClose: () => void }) => <Modal open={!!id} wide title="Operation details" onClose={onClose}>{id && <OperationDetail id={id} />}</Modal>;

/** The log itself. Used in the Activity Center and, fixed to one server, in the server's own history. */
export function ActivityLog({ serverId }: { serverId?: string }) {
  const [params, setParams] = useSearchParams(), { can } = useAuth(), live = useConnected();
  const [open, setOpen] = useState<string | null>(null), [filters, setFilters] = useState(KEYS.some((k) => k !== "q" && k !== "category" && params.get(k))), [text, setText] = useState(params.get("q") ?? "");
  const get = (k: string) => params.get(k) ?? "", sort = get("sort") || "time", order = get("order") || "desc", page = Number(get("page")) || 1;
  const set = (change: Record<string, string>) => setParams((old) => { const next = new URLSearchParams(old); if (!("page" in change)) next.delete("page"); Object.entries(change).forEach(([k, v]) => v ? next.set(k, v) : next.delete(k)); return next; }, { replace: true });
  useEffect(() => { if (text === get("q")) return; const t = setTimeout(() => set({ q: text }), 300); return () => clearTimeout(t); }, [text]);
  useEffect(() => setText(get("q")), [params.get("q")]);

  const query = new URLSearchParams();
  KEYS.forEach((k) => { const v = get(k); if (v) query.set(k, k === "since" ? new Date(`${v}T00:00`).toISOString() : k === "until" ? new Date(`${v}T23:59:59.999`).toISOString() : v); });
  if (serverId) query.set("server_id", serverId);
  query.set("sort", sort); query.set("order", order);
  const list = useQuery({ queryKey: ["activity", query.toString(), page], queryFn: () => api<{ items: Activity[]; total: number }>(`/api/activity?${query}&page=${page}&size=25`), placeholderData: keepPreviousData });
  const options = useQuery({ queryKey: ["activity-options"], queryFn: () => api<Options>("/api/activity/options") });
  const active = KEYS.filter((k) => k !== "q" && k !== "category" && get(k)).length;
  const Head = ({ by, children, className = "" }: { by: string; children: string; className?: string }) => <th scope="col" aria-sort={sort === by ? (order === "asc" ? "ascending" : "descending") : undefined} className={`px-3 py-2 text-left font-medium ${className}`}>
    <button type="button" onClick={() => set({ sort: by, order: sort === by && order === "desc" ? "asc" : "desc" })} className={`inline-flex items-center gap-1 hover:text-bone ${sort === by ? "text-bone" : ""}`}><T>{children}</T>{sort === by && <ChevronDown size={13} className={order === "asc" ? "rotate-180" : ""} aria-hidden />}</button></th>;
  return <Panel flush>
    <div className="flex gap-1 overflow-x-auto border-b border-line px-2 py-2 [scrollbar-width:none]">{CATEGORIES.filter(([k]) => !serverId || !["administrator", "security", "system"].includes(k)).map(([k, name]) => <button key={k} type="button" aria-pressed={get("category") === k} onClick={() => set({ category: k })}
      className={`min-h-8 shrink-0 rounded-md px-3 font-medium ${get("category") === k ? "bg-blood text-white" : "text-mute hover:bg-raised hover:text-bone"}`}><T>{name}</T></button>)}</div>
    <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
      <input type="search" aria-label="Search the activity" placeholder="Search results, names, errors or an ID" className="field max-w-sm flex-1" value={text} onChange={(e) => setText(e.target.value)} />
      <Button icon={<SlidersHorizontal size={14} />} aria-expanded={filters} onClick={() => setFilters(!filters)}>{active ? `Filters (${active})` : "Filters"}</Button>
      <span className="ml-auto inline-flex items-center gap-2 text-mute"><i aria-hidden className={`size-2 rounded-full ${live ? "animate-pulse-dot bg-good" : "bg-warn"}`} />{live ? "Live" : "Reconnecting"}</span>
      {can("logs.export") && <><a className="inline-flex min-h-9 items-center gap-2 rounded-md border border-line-strong px-3 font-semibold hover:border-hot" href={`/api/activity/export?${query}&format=csv`} download><Download size={14} />CSV</a>
        <a className="inline-flex min-h-9 items-center gap-2 rounded-md border border-line-strong px-3 font-semibold hover:border-hot" href={`/api/activity/export?${query}&format=json`} download><Download size={14} />JSON</a></>}
    </div>
    {filters && <div className="grid gap-3 border-b border-line bg-pit p-3 sm:grid-cols-2 lg:grid-cols-4">
      {!serverId && <Field label="Server">{(id) => <select id={id} className="field" value={get("server_id")} onChange={(e) => set({ server_id: e.target.value })}><option value="">All servers</option>{options.data?.servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>}
      <Field label="Administrator">{(id) => <select id={id} className="field" value={get("administrator_id")} onChange={(e) => set({ administrator_id: e.target.value })}><option value="">Everyone</option>{options.data?.administrators.map((a) => <option key={a.id} value={a.id}>{a.name ?? a.id}</option>)}</select>}</Field>
      <Field label="Action">{(id) => <select id={id} className="field" value={get("action")} onChange={(e) => set({ action: e.target.value })}><option value="">Every action</option>{options.data?.actions.map((a) => <option key={a} value={a}>{actionName(a)}</option>)}</select>}</Field>
      <Field label="Status">{(id) => <select id={id} className="field" value={get("status")} onChange={(e) => set({ status: e.target.value })}><option value="">Any status</option>{STATUSES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}</Field>
      <Field label="From">{(id) => <input id={id} type="date" className="field" value={get("since")} max={get("until") || undefined} onChange={(e) => set({ since: e.target.value })} />}</Field>
      <Field label="Until">{(id) => <input id={id} type="date" className="field" value={get("until")} min={get("since") || undefined} onChange={(e) => set({ until: e.target.value })} />}</Field>
      <Field label="Channel, role or message ID">{(id) => <input id={id} className="field num" inputMode="numeric" maxLength={40} value={get("resource_id")} onChange={(e) => set({ resource_id: e.target.value.trim() })} />}</Field>
      <div className="flex items-end"><Button tone="quiet" onClick={() => { setText(""); set(Object.fromEntries(KEYS.map((k) => [k, ""]))); }}>Clear everything</Button></div>
    </div>}
    {list.error ? <div className="p-4"><ErrorBox text={errorText(list.error)} onRetry={() => list.refetch()} /></div> : !list.data ? <Skeleton className="m-4 h-72" /> : !list.data.items.length ? <Empty title="Nothing found">Try another search or fewer filters.</Empty>
      : <div className={`overflow-x-auto transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}><table className="w-full border-collapse"><thead className="text-[12px] text-mute"><tr className="border-b border-line"><Head by="time">When</Head><Head by="status">Status</Head><Head by="action">What</Head>{!serverId && <Head by="server" className="max-md:hidden">Server</Head>}<Head by="administrator" className="max-sm:hidden">Who</Head><Head by="duration" className="max-lg:hidden">Took</Head><th className="w-8" /></tr></thead>
        <tbody>{list.data.items.map((a) => <Fragment key={a.operation_id}>
          <motion.tr layout="position" initial={{ backgroundColor: "rgba(192,0,32,.28)" }} animate={{ backgroundColor: "rgba(192,0,32,0)" }} transition={{ duration: 1.2 }} onClick={() => setOpen(open === a.operation_id ? null : a.operation_id)} className="cursor-pointer border-b border-line hover:bg-raised!">
            <td className="whitespace-nowrap px-3 py-2.5 text-mute" title={dateTime(a.requested_at)}>{ago(a.requested_at)}</td><td className="px-3"><StatusMark status={a.status} /></td>
            <td className="min-w-48 px-3"><span className="block font-medium">{actionName(a.action_type)}</span><span className="line-clamp-1 text-[12px] text-mute">{a.error_message ?? a.result ?? a.target_resource_name}</span></td>
            {!serverId && <td className="max-w-48 truncate px-3 max-md:hidden">{a.server_name_snapshot ?? "–"}</td>}<td className="max-w-40 truncate px-3 max-sm:hidden">{a.administrator_name ?? "REDGUARD"}</td><td className="num whitespace-nowrap px-3 text-mute max-lg:hidden">{duration(a.duration_ms)}</td>
            <td className="pr-3"><button type="button" aria-expanded={open === a.operation_id} aria-label="Show details" className="grid size-7 place-items-center text-mute"><ChevronDown size={15} className={`transition-transform ${open === a.operation_id ? "rotate-180" : ""}`} /></button></td></motion.tr>
          {open === a.operation_id && <tr className="border-b border-line bg-pit"><td colSpan={7} className="p-4 sm:p-5"><OperationDetail id={a.operation_id} /></td></tr>}</Fragment>)}</tbody></table></div>}
    {list.data && <div className="flex flex-wrap items-center justify-between gap-3 p-3"><span className="num text-mute">{count(list.data.total)} {list.data.total === 1 ? "entry" : "entries"}</span><Pager page={page} pages={Math.ceil(list.data.total / 25)} onChange={(p) => set({ page: String(p) })} /></div>}
  </Panel>;
}

export function ActivityCenter() {
  const [params, setParams] = useSearchParams();
  const { data: s, error } = useQuery({ queryKey: ["statistics"], queryFn: () => api<Statistics>("/api/activity/statistics") });
  return <div className="grid gap-5"><Title>Activity Center</Title>
    {error ? <ErrorBox text={errorText(error)} /> : !s ? <Skeleton className="h-64" /> : <>
      <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">{([["All operations", s.total], ["Successful", s.successful], ["Failed or refused", s.failed], ["Today", s.today], ["This week", s.week], ["This month", s.month]] as const).map(([k, v]) => <div key={k} className="bg-panel px-4 py-3"><dt className="truncate text-mute"><T>{k}</T></dt><dd className="num m-0 text-2xl font-semibold">{count(v)}</dd></div>)}</dl>
      <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr_1fr]"><Panel title="Operations per day"><DailyChart days={s.daily} /></Panel>
        <Panel title="Busiest servers"><Ranking empty="Nothing yet" items={s.servers.slice(0, 6).map((x) => ({ key: x.id, label: x.name, value: x.count }))} /></Panel><Panel title="Most used actions"><Ranking empty="Nothing yet" items={s.actions.slice(0, 6).map((x) => ({ key: x.name, label: actionName(x.name), value: x.count }))} /></Panel></div></>}
    <ActivityLog />
    <OperationModal id={params.get("operation")} onClose={() => setParams((p) => { const n = new URLSearchParams(p); n.delete("operation"); return n; }, { replace: true })} />
  </div>;
}
