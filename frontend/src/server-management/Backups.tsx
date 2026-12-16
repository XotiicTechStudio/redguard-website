import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { Button, Checkbox, ConfirmPhrase, Empty, ErrorBox, Modal, Note, Panel, Skeleton } from "../components/ui";
import { api, errorText } from "../lib/api";
import { ago, bytes, dateTime } from "../lib/format";
import { succeeded } from "../lib/operation";
import type { Backup } from "../lib/types";
import { useBlocked, useControl } from "./context";

interface Part { create: string[]; update: { name: string }[]; skipped: { name: string; reason: string }[] }
interface Plan { roles: Part; channels: Part; settings: string[]; kept: { roles: number; channels: number } }
const PARTS = [["roles", "Roles"], ["channels", "Channels"], ["permissions", "Channel permissions"], ["settings", "Server settings"]] as const;

export function Restore({ backup, onClose }: { backup: Backup; onClose: () => void }) {
  const { server, op } = useControl(), [parts, setParts] = useState<string[]>(PARTS.map(([k]) => k)), [phrase, setPhrase] = useState("");
  const { data: p, error } = useQuery({ queryKey: ["plan", backup.id], queryFn: () => api<Plan>(`/api/servers/${server.id}/backups/${backup.id}/plan`), staleTime: 0 });
  const line = (name: string, x: Part) => <li><strong>{name}:</strong> {x.create.length} created again, {x.update.length} changed, {x.skipped.length} skipped{x.skipped.length > 0 && <span className="block text-mute">{x.skipped.slice(0, 5).map((s) => `${s.name}: ${s.reason}`).join("; ")}</span>}</li>;
  return <Modal open wide title="Restore a backup" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="danger" busy={op.busy} disabled={!p || !parts.length || phrase !== server.name} onClick={async () => { if (succeeded(await op.run("backup.restore", { backup_id: backup.id, parts }, phrase))) onClose(); }}>Restore now</Button></>}>
    {error ? <ErrorBox text={errorText(error)} /> : !p ? <Skeleton className="h-40" /> : <div className="grid gap-4"><ul className="m-0 grid gap-2 pl-5">{line("Roles", p.roles)}{line("Channels", p.channels)}<li><strong>Settings:</strong> {p.settings.length ? `${p.settings.length} changed` : "no change"}</li><li>{p.kept.roles} roles and {p.kept.channels} channels that are newer than the backup stay as they are.</li></ul>
      <div className="flex flex-wrap gap-5">{PARTS.map(([k, n]) => <Checkbox key={k} label={n} checked={parts.includes(k)} onChange={(on) => setParts(on ? [...parts, k] : parts.filter((x) => x !== k))} />)}</div><Note>Messages can't be brought back, because Discord doesn't make them available. A fresh backup is made before anything changes.</Note><ConfirmPhrase phrase={server.name} value={phrase} onChange={setPhrase} /></div>}</Modal>;
}
export function Backups() {
  const { server, op } = useControl(), blocked = useBlocked("backups.create", 5), noRestore = useBlocked("backups.restore", 5, 4, 28), [label, setLabel] = useState(""), [view, setView] = useState<Backup | null>(null), [restore, setRestore] = useState<Backup | null>(null);
  const { data, error } = useQuery({ queryKey: ["backups", server.id], queryFn: () => api<Backup[]>(`/api/servers/${server.id}/backups`) });
  const full = useQuery({ queryKey: ["backup", view?.id], queryFn: () => api<{ data: { roles: { id: string; name: string }[]; channels: { id: string; name: string; type: string }[] } }>(`/api/servers/${server.id}/backups/${view!.id}`), enabled: !!view });
  return <Panel title="Backups" flush action={<form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (succeeded(await op.run("backup.create", { label }))) setLabel(""); }}><input aria-label="Name of the backup" placeholder="Name (optional)" className="field w-44" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} /><Button type="submit" tone="primary" disabled={!!blocked} busy={op.busy}>Back up now</Button></form>}>
    <p className="m-0 border-b border-line px-4 py-3 text-mute">Saves settings, roles, channels and permissions. Messages are not included, because Discord doesn't make them available. A fresh start also saves who had which role.</p>{blocked && <div className="p-4"><Note>{blocked}</Note></div>}
    {error ? <div className="p-4"><ErrorBox text={errorText(error)} /></div> : !data ? <Skeleton className="m-4 h-32" /> : !data.length ? <Empty title="No backups yet" /> : <ul className="m-0 list-none divide-y divide-line p-0">{data.map((b) => <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.label || (b.automatic ? "Automatic backup" : "Backup")}</span><span className="num block text-[12px] text-mute" title={dateTime(b.created_at)}>{ago(b.created_at)}, {b.channel_count} channels, {b.role_count} roles, {bytes(b.bytes)}</span></span>
      <Button onClick={() => setView(b)}>View</Button><a download href={`/api/servers/${server.id}/backups/${b.id}/download`} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-line-strong px-3 text-[13px] font-semibold hover:border-hot"><Download size={14} />Download</a><Button tone="danger" disabled={!!noRestore} title={noRestore ?? undefined} onClick={() => setRestore(b)}>Restore</Button></li>)}</ul>}
    <Modal open={!!view} title={view ? `Backup from ${dateTime(view.created_at)}` : ""} onClose={() => setView(null)}>{!full.data ? <Skeleton className="h-40" /> : <div className="grid gap-5 sm:grid-cols-2"><div><h3 className="label m-0 mb-2">Channels</h3><ul className="m-0 pl-5">{full.data.data.channels.map((c) => <li key={c.id}>{c.name} <span className="text-mute">{c.type}</span></li>)}</ul></div><div><h3 className="label m-0 mb-2">Roles</h3><ul className="m-0 pl-5">{full.data.data.roles.map((r) => <li key={r.id}>{r.name}</li>)}</ul></div></div>}</Modal>
    {restore && <Restore backup={restore} onClose={() => setRestore(null)} />}</Panel>;
}
