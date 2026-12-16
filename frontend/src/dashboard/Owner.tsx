import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Avatar, Button, Checkbox, Empty, ErrorBox, Field, Modal, Panel, Skeleton, StatusMark, Tabs, Toggle, useToast } from "../components/ui";
import { api, errorText } from "../lib/api";
import { ago, dateTime } from "../lib/format";
import { Title } from "../lib/site";
import type { Activity, Admin, Permission, Server } from "../lib/types";

type Row = Admin & { password_set: boolean };
interface Admins { admins: Row[]; permissions: { key: Permission; label: string }[] }
interface Session { id: string; current: boolean; user_id: string; username: string | null; user_agent: string | null; created_at: string; last_seen_at: string }
interface Security { retention_days: number; events: { id: string; kind: string; client: string; detail: unknown; created_at: string }[] }
const TABS = [["admins", "Who gets in"], ["message", "Message to owners"], ["sessions", "Signed in now"], ["logins", "Sign-in history"], ["security", "Security events"]] as const;

function useAct(key: string) {
  const client = useQueryClient(), toast = useToast();
  return useMutation({ mutationFn: (v: { path: string; method: string; body?: unknown; done: string; then?: () => void }) => api(v.path, { method: v.method, body: v.body }), onError: (e) => toast(errorText(e), "bad"), onSuccess: (_, v) => { toast(v.done, "good"); void client.invalidateQueries({ queryKey: [key] }); v.then?.(); } });
}

function AdminEditor({ admin, all, onClose }: { admin: Row | null; all: Admins["permissions"]; onClose: () => void }) {
  const act = useAct("admins"), servers = useQuery({ queryKey: ["servers"], queryFn: () => api<Server[]>("/api/servers") });
  const [id, setId] = useState(admin?.id ?? ""), [d, setD] = useState({ permissions: admin?.permissions ?? [], all_servers: admin?.all_servers ?? false, server_ids: admin?.server_ids ?? [], active: admin?.active ?? true });
  const flip = <X,>(list: X[], x: X) => list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
  return <Modal open wide title={admin ? `Access for ${admin.username ?? admin.id}` : "Let someone in"} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" busy={act.isPending} disabled={!/^\d{15,20}$/.test(id.trim())} onClick={() => act.mutate({ path: `/api/owner/admins${admin ? `/${admin.id}` : ""}`, method: admin ? "PUT" : "POST", body: admin ? d : { ...d, discord_id: id.trim() }, done: "Access saved.", then: onClose })}>Save access</Button></>}><div className="grid gap-5">
    {!admin && <Field label="Discord user ID">{(f) => <input id={f} className="field num" inputMode="numeric" maxLength={20} value={id} onChange={(e) => setId(e.target.value)} placeholder="18 or 19 digits" />}</Field>}
    <Toggle label="Access is on" detail="Turn it off to lock them out without losing these settings" checked={d.active} onChange={(active) => setD({ ...d, active })} />
    <fieldset className="m-0 border-0 p-0"><legend className="label mb-2 flex w-full justify-between p-0"><span>What they may do</span><button type="button" className="underline underline-offset-4" onClick={() => setD({ ...d, permissions: d.permissions.length === all.length ? [] : all.map((p) => p.key) })}>{d.permissions.length === all.length ? "None" : "All"}</button></legend><div className="grid gap-2 sm:grid-cols-2">{all.map((p) => <Checkbox key={p.key} label={p.label} checked={d.permissions.includes(p.key)} onChange={() => setD({ ...d, permissions: flip(d.permissions, p.key) })} />)}</div></fieldset>
    <Toggle label="All servers" detail="Including ones the bot joins later" checked={d.all_servers} onChange={(all_servers) => setD({ ...d, all_servers })} />{!d.all_servers && <div className="grid gap-2 sm:grid-cols-2">{servers.data?.map((s) => <Checkbox key={s.id} label={s.name} checked={d.server_ids.includes(s.id)} onChange={() => setD({ ...d, server_ids: flip(d.server_ids, s.id) })} />)}</div>}
    <p className="m-0 text-mute">They also need the matching permission on Discord. The same people can use the ! commands.</p></div></Modal>;
}

function Admins() {
  const [editing, setEditing] = useState<Row | null | undefined>(undefined), [ask, setAsk] = useState<{ admin: Row; what: "remove" | "password" } | null>(null), act = useAct("admins");
  const { data, error } = useQuery({ queryKey: ["admins"], queryFn: () => api<Admins>("/api/owner/admins") });
  if (error) return <ErrorBox text={errorText(error)} />; if (!data) return <Skeleton className="h-40" />;
  const removing = ask?.what === "remove", name = ask?.admin.username ?? ask?.admin.id;
  return <Panel title="Who gets in" flush action={<Button tone="primary" onClick={() => setEditing(null)}>Let someone in</Button>}><ul className="m-0 list-none divide-y divide-line p-0">{data.admins.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><Avatar src={a.avatar_url} name={a.username ?? a.id} size={38} /><span className="min-w-0 flex-1"><span className="block font-medium">{a.username ?? "Hasn't signed in yet"}{!a.active && <span className="ml-2 text-warn">Locked out</span>}</span><span className="num block text-[12px] text-mute">{a.id}, last sign-in {ago(a.last_login_at)}, {a.password_set ? "password set" : "no password yet"}</span></span>
    {a.is_owner ? <span className="text-mute">Owner, can do everything</span> : <><Button onClick={() => setEditing(a)}>Change access</Button>{a.password_set && <Button onClick={() => setAsk({ admin: a, what: "password" })}>Reset password</Button>}<Button tone="danger" onClick={() => setAsk({ admin: a, what: "remove" })}>Remove</Button></>}</li>)}</ul>
    {editing !== undefined && <AdminEditor admin={editing} all={data.permissions} onClose={() => setEditing(undefined)} />}
    <Modal open={!!ask} title={removing ? "Remove access" : "Reset the password"} onClose={() => setAsk(null)} footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button tone="danger" busy={act.isPending} onClick={() => ask && act.mutate({ path: `/api/owner/admins/${ask.admin.id}${removing ? "" : "/reset-password"}`, method: removing ? "DELETE" : "POST", done: removing ? "Removed and signed out." : "Password removed. They choose a new one next time.", then: () => setAsk(null) })}>{removing ? "Remove access" : "Reset password"}</Button></>}>{removing ? `${name} is signed out everywhere and can't get in anymore.` : `${name} is signed out and chooses a new password after the next Discord sign-in.`}</Modal></Panel>;
}

function OwnerMessage() {
  const act = useAct("owner-message"), { data, error } = useQuery({ queryKey: ["owner-message"], queryFn: () => api<{ enabled: boolean; message: string; default: string; link: string }>("/api/owner/owner-message") }), [text, setText] = useState(""), [on, setOn] = useState(false);
  useEffect(() => { if (data) { setText(data.message); setOn(data.enabled); } }, [data]);
  if (error) return <ErrorBox text={errorText(error)} />; if (!data) return <Skeleton className="h-40" />;
  return <Panel title="Message to server owners"><div className="grid gap-5"><Toggle label="Send it by itself when the bot joins a new server" detail="Once per owner. For servers it's already in, use the button on the server's page." checked={on} onChange={setOn} /><Field label="The message" hint={`${text.length}/1500`}>{(id) => <textarea id={id} className="field min-h-48" maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} />}</Field><p className="m-0 text-mute">{"{owner}"}, {"{server}"} and {"{link}"} are filled in. The link is {data.link}</p>
    <div className="flex gap-2"><Button tone="primary" busy={act.isPending} disabled={!text.trim()} onClick={() => act.mutate({ path: "/api/owner/owner-message", method: "PUT", body: { enabled: on, message: text }, done: "Message saved." })}>Save message</Button><Button onClick={() => setText(data.default)}>Use the original text</Button></div></div></Panel>;
}

function Sessions() {
  const act = useAct("sessions"), { data, error } = useQuery({ queryKey: ["sessions"], queryFn: () => api<Session[]>("/api/owner/sessions") });
  return <Panel title="Signed in now" flush>{error ? <div className="p-4"><ErrorBox text={errorText(error)} /></div> : !data ? <Skeleton className="m-4 h-24" /> : <ul className="m-0 list-none divide-y divide-line p-0">{data.map((s) => <li key={s.id} className="flex items-center gap-3 px-4 py-3"><span className="min-w-0 flex-1"><span className="block font-medium">{s.username ?? s.user_id}{s.current && <span className="ml-2 text-good">This is you</span>}</span><span className="block truncate text-[12px] text-mute">Active {ago(s.last_seen_at)}, since {dateTime(s.created_at)}, {s.user_agent}</span></span>{!s.current && <Button tone="danger" disabled={act.isPending} onClick={() => act.mutate({ path: `/api/owner/sessions/${s.id}`, method: "DELETE", done: "Signed out." })}>Sign out</Button>}</li>)}</ul>}</Panel>;
}
function Logins() {
  const { data, error } = useQuery({ queryKey: ["logins"], queryFn: () => api<Activity[]>("/api/owner/logins") });
  return <Panel title="Sign-in history" flush>{error ? <div className="p-4"><ErrorBox text={errorText(error)} /></div> : !data ? <Skeleton className="m-4 h-24" /> : !data.length ? <Empty title="Nobody has signed in yet" /> : <ul className="m-0 list-none divide-y divide-line p-0">{data.map((l) => <li key={l.operation_id} className="flex items-center gap-4 px-4 py-2.5"><span className="w-20"><StatusMark status={l.status} /></span><span className="flex-1">{l.administrator_name ?? l.administrator_id}: {l.error_message ?? l.result}</span><time className="text-[12px] text-mute">{dateTime(l.requested_at)}</time></li>)}</ul>}</Panel>;
}
function SecurityEvents() {
  const { data, error } = useQuery({ queryKey: ["security"], queryFn: () => api<Security>("/api/owner/security-events") });
  return <Panel title="Security events" flush>{error ? <div className="p-4"><ErrorBox text={errorText(error)} /></div> : !data ? <Skeleton className="m-4 h-24" /> : <><p className="m-0 border-b border-line px-4 py-3 text-mute">Deleted after {data.retention_days} days. Visitors appear as a scrambled code, never as an IP address.</p>{!data.events.length ? <Empty title="All quiet" /> : <ul className="m-0 list-none divide-y divide-line p-0">{data.events.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-4 px-4 py-2.5"><span className="font-medium">{e.kind.replace(/_/g, " ")}</span><span className="min-w-0 flex-1 truncate text-mute">{e.detail ? JSON.stringify(e.detail) : ""}</span><span className="num text-[12px] text-mute">{e.client}</span><time className="text-[12px] text-mute">{dateTime(e.created_at)}</time></li>)}</ul>}</>}</Panel>;
}
export function Owner() {
  const { tab = "admins" } = useParams(), navigate = useNavigate(), key = (TABS.some(([k]) => k === tab) ? tab : "admins") as typeof TABS[number][0];
  return <div className="grid gap-5"><Title>Owner area</Title><Tabs label="Owner area" value={key} onChange={(k) => navigate(`/admin/owner/${k}`)} tabs={TABS.map(([k, label]) => ({ key: k, label }))} />{key === "admins" ? <Admins /> : key === "message" ? <OwnerMessage /> : key === "sessions" ? <Sessions /> : key === "logins" ? <Logins /> : <SecurityEvents />}</div>;
}
