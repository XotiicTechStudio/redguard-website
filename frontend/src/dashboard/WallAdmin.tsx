import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "../authentication/Auth";
import { ImagePicker } from "../components/ImagePicker";
import { Avatar, Button, Checkbox, Empty, ErrorBox, Field, Modal, Panel, Skeleton, useToast } from "../components/ui";
import { api, errorText, type Upload } from "../lib/api";
import { actionName, ago, dateOnly } from "../lib/format";
import lines from "../lib/lines.json";
import { Title } from "../lib/site";
import type { Server, WallAdminEntry } from "../lib/types";

const REASONS = lines.filter((l) => l.group === "reason").map((l) => l.text), STATES = { awaiting_consent: "Not public yet", published: "Public", removed: "Taken down" };
interface Event { operation_id: string; action_type: string; result: string | null; requested_at: string }

function Editor({ entry, onClose }: { entry: WallAdminEntry | null; onClose: () => void }) {
  const toast = useToast(), client = useQueryClient(), { me } = useAuth();
  const servers = useQuery({ queryKey: ["servers"], queryFn: () => api<Server[]>("/api/servers") });
  const [server, setServer] = useState(entry?.server_id ?? ""), [event, setEvent] = useState(entry?.operation_id ?? ""), [reason, setReason] = useState(entry?.reason ?? REASONS[0]), [invite, setInvite] = useState(entry?.invite_url ?? ""), [image, setImage] = useState<Upload | null>(null), [agreed, setAgreed] = useState(false), [problem, setProblem] = useState("");
  const events = useQuery({ queryKey: ["wall-events", server], queryFn: () => api<Event[]>(`/api/servers/${server}/wall-events`), enabled: !!server });
  const save = useMutation({ mutationFn: async () => {
    const row = await api<WallAdminEntry>(`/api/servers/${server}/wall`, { method: "PUT", body: { operation_id: event, reason, invite_url: invite.trim() || null, image_id: image?.id ?? null } });
    if (agreed && row.can_publish) await api(`/api/servers/${server}/wall/publish`, { method: "POST", body: { content_hash: row.content_hash, owner_agreed: true } });
  }, onSuccess: () => { toast(agreed ? "It's on the Naughty List." : "Saved, but not public yet.", "good"); void client.invalidateQueries({ queryKey: ["wall"] }); onClose(); }, onError: (e) => setProblem(errorText(e)) });
  return <Modal open wide title={entry ? `Edit ${entry.server_name}` : "Add to the Naughty List"} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" busy={save.isPending} disabled={!server || !event || reason.trim().length < 5} onClick={() => save.mutate()}>{agreed ? "Publish" : "Save"}</Button></>}><div className="grid gap-4">
    <Field label="Server">{(id) => <select id={id} className="field" disabled={!!entry} value={server} onChange={(e) => { setServer(e.target.value); setEvent(""); }}><option value="">Choose a server</option>{servers.data?.filter((s) => s.connected).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>
    <Field label="What really happened">{(id) => <select id={id} className="field" disabled={!server} value={event} onChange={(e) => setEvent(e.target.value)}><option value="">{events.data && !events.data.length ? "Nothing has happened in this server yet" : "Choose an event"}</option>{events.data?.map((e) => <option key={e.operation_id} value={e.operation_id}>{dateOnly(e.requested_at)}: {e.result ?? actionName(e.action_type)}</option>)}</select>}</Field>
    <Field label="The reason visitors see" hint={`${reason.length}/140`}>{(id) => <><input id={id} className="field" maxLength={140} value={reason} onChange={(e) => setReason(e.target.value)} /><span className="flex flex-wrap gap-1.5">{REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="rounded-md border border-line px-2 py-1 text-[12px] text-mute hover:border-hot hover:text-bone">{r}</button>)}</span></>}</Field>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Invite link (optional)">{(id) => <input id={id} className="field" placeholder="https://discord.gg/..." value={invite} onChange={(e) => setInvite(e.target.value)} />}</Field><Field label="Picture (optional)">{() => <ImagePicker purpose="wall" label="Choose an image" value={image?.url ?? null} onChange={setImage} />}</Field></div>
    {(me.is_owner || entry?.can_publish) && <Checkbox checked={agreed} onChange={setAgreed} label="The owner of this server agreed to be listed. Publish it right away." />}{problem && <ErrorBox text={problem} />}</div></Modal>;
}

export function WallAdmin() {
  const [editing, setEditing] = useState<WallAdminEntry | null | undefined>(undefined), client = useQueryClient(), toast = useToast();
  const { data, error, refetch } = useQuery({ queryKey: ["wall"], queryFn: () => api<WallAdminEntry[]>("/api/wall") });
  const down = useMutation({ mutationFn: (id: string) => api(`/api/servers/${id}/wall`, { method: "DELETE" }), onSuccess: () => { toast("Taken off the front page.", "good"); void client.invalidateQueries({ queryKey: ["wall"] }); }, onError: (e) => toast(errorText(e), "bad") });
  return <div className="grid gap-5"><div className="flex flex-wrap items-center justify-between gap-3"><Title>Naughty List</Title><Button tone="primary" onClick={() => setEditing(null)}>Add a server</Button></div>
    {error ? <ErrorBox text={errorText(error)} onRetry={() => refetch()} /> : !data ? <Skeleton className="h-40" /> : <Panel flush>{!data.length ? <Empty title="Nobody is on the list yet">Add a server whose owner agreed. The jester reads the reason out loud on the front page.</Empty> : <ul className="m-0 list-none divide-y divide-line p-0">{data.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-4 p-4"><Avatar src={e.icon_url} name={e.server_name} size={42} /><div className="min-w-0 flex-1"><p className="m-0 font-semibold">{e.server_name}</p><p className="m-0 break-words">{e.reason}</p><p className="m-0 text-[12px] text-mute">{STATES[e.status]}, changed {ago(e.updated_at)}</p></div>
      <Button onClick={() => setEditing(e)}>{e.status === "published" ? "Edit" : "Edit and publish"}</Button>{e.status !== "removed" && <Button tone="danger" disabled={down.isPending} onClick={() => down.mutate(e.server_id)}>Take down</Button>}</li>)}</ul>}</Panel>}
    {editing !== undefined && <Editor entry={editing} onClose={() => setEditing(undefined)} />}</div>;
}
