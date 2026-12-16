import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Avatar, Button, CopyButton, Empty, ErrorBox, Field, Note, Panel, Skeleton, Toggle } from "../components/ui";
import { api, errorText } from "../lib/api";
import { ago, count } from "../lib/format";
import type { Invite } from "../lib/types";
import { useBlocked, useControl } from "./context";

const AGES: [number, string][] = [[1800, "30 minutes"], [3600, "1 hour"], [43200, "12 hours"], [86400, "1 day"], [604800, "7 days"], [0, "Never"]];
export function Invites() {
  const { live, op, server } = useControl(), blocked = useBlocked("invites.manage", 0), navigate = useNavigate();
  const rooms = live.channels.filter((c) => ["text", "voice", "announcement", "forum", "stage"].includes(c.type));
  const [d, setD] = useState({ channel_id: rooms[0]?.id ?? "", max_age: 86400, max_uses: 0, temporary: false });
  const { data, error } = useQuery({ queryKey: ["invites", server.id], queryFn: () => api<Invite[]>(`/api/servers/${server.id}/invites`) });
  return <div className="grid items-start gap-5 lg:grid-cols-[20rem_1fr]"><Panel title="New invitation">{blocked && <div className="mb-4"><Note>{blocked}</Note></div>}<fieldset disabled={!!blocked || op.busy} className="m-0 grid gap-4 border-0 p-0">
    <Field label="Channel">{(id) => <select id={id} className="field" value={d.channel_id} onChange={(e) => setD({ ...d, channel_id: e.target.value })}>{rooms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>
    <Field label="Expires after">{(id) => <select id={id} className="field" value={d.max_age} onChange={(e) => setD({ ...d, max_age: Number(e.target.value) })}>{AGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>}</Field>
    <Field label="How many people" hint="0 means no limit">{(id) => <input id={id} type="number" min={0} max={100} className="field" value={d.max_uses} onChange={(e) => setD({ ...d, max_uses: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />}</Field>
    <Toggle label="Temporary membership" detail="They leave when they go offline without a role" checked={d.temporary} onChange={(temporary) => setD({ ...d, temporary })} /><Button tone="primary" busy={op.busy} disabled={!d.channel_id} onClick={() => op.run("invite.create", d)}>Create invitation</Button></fieldset></Panel>
    <Panel title="Invitations" flush>{error ? <div className="p-4"><ErrorBox text={errorText(error)} /></div> : !data ? <Skeleton className="m-4 h-32" /> : !data.length ? <Empty title="No invitations yet" /> : <ul className="m-0 list-none divide-y divide-line p-0">{data.map((i) => <li key={i.code} className="flex flex-wrap items-center gap-3 px-4 py-3">
      <Avatar src={server.icon_url} name={server.name} size={34} /><span className="min-w-0 flex-1"><span className="block select-all font-medium">{i.url}</span><span className="block text-[12px] text-mute">#{i.channel_name}, used {count(i.uses)}{i.max_uses ? ` of ${i.max_uses}` : ""} times, {i.expires_at ? `expires ${ago(i.expires_at)}` : "never expires"}{i.inviter ? `, by ${i.inviter}` : ""}</span></span>
      <CopyButton text={i.url} /><Button onClick={() => navigate(`/admin/servers/${server.id}/messages?invite=${i.code}`)}>Use in a message</Button><Button tone="danger" disabled={!!blocked || op.busy} onClick={() => op.run("invite.revoke", { code: i.code })}>Revoke</Button></li>)}</ul>}</Panel></div>;
}
