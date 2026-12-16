import { ArrowDown, ArrowUp, Lock, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Checkbox, ConfirmPhrase, Field, IconButton, Modal, Note, Panel, Toggle } from "../components/ui";
import { count, hex } from "../lib/format";
import { succeeded } from "../lib/operation";
import { DISCORD_PERMISSIONS, bit, summary } from "../lib/permissions";
import type { Role } from "../lib/types";
import { useBlocked, useControl } from "./context";

function Editor({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const { op } = useControl(), [d, setD] = useState({ name: role?.name ?? "", color: role?.color ?? 0, hoist: role?.hoist ?? false, mentionable: role?.mentionable ?? false, permissions: role?.permissions ?? "0" });
  const bits = BigInt(d.permissions), changed = Object.fromEntries(Object.entries(d).filter(([k, v]) => !role || v !== role[k as keyof Role]));
  const save = async () => { if (succeeded(await op.run(role ? "role.edit" : "role.create", role ? { role_id: role.id, ...changed } : d))) onClose(); };
  return <Modal open wide title={role ? `Edit ${role.name}` : "New role"} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" busy={op.busy} disabled={!d.name.trim() || !Object.keys(changed).length} onClick={save}>{role ? "Save role" : "Create role"}</Button></>}>
    <div className="grid gap-5"><div className="grid gap-4 sm:grid-cols-[1fr_auto]">{!role?.is_default && <><Field label="Name">{(id) => <input id={id} className="field" maxLength={100} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />}</Field>
      <Field label="Colour" hint={d.color ? hex(d.color) : "None"}>{(id) => <input id={id} type="color" className="h-9 w-28 bg-transparent" value={`#${d.color.toString(16).padStart(6, "0")}`} onChange={(e) => setD({ ...d, color: parseInt(e.target.value.slice(1), 16) })} />}</Field></>}</div>
      {!role?.is_default && <><Toggle label="Show separately in the member list" checked={d.hoist} onChange={(hoist) => setD({ ...d, hoist })} /><Toggle label="Anyone can mention this role" checked={d.mentionable} onChange={(mentionable) => setD({ ...d, mentionable })} /></>}
      {DISCORD_PERMISSIONS.map((g) => <fieldset key={g.group} className="m-0 border-0 p-0"><legend className="label mb-2 p-0">{g.group}</legend><div className="grid gap-2 sm:grid-cols-2">{g.items.map(([n, b]) => <Checkbox key={b} label={n} checked={(bits & bit(b)) !== 0n} onChange={() => setD({ ...d, permissions: String(bits ^ bit(b)) })} />)}</div></fieldset>)}</div></Modal>;
}

export function Roles() {
  const { live, op, server } = useControl(), blocked = useBlocked("roles.manage", 28), noDelete = useBlocked("roles.delete", 28);
  const [editing, setEditing] = useState<Role | null | undefined>(undefined), [picked, setPicked] = useState<string[]>([]), [deleting, setDeleting] = useState(false), [phrase, setPhrase] = useState("");
  const roles = [...live.roles].sort((a, b) => b.position - a.position), movable = roles.filter((r) => !r.blocked && !r.is_default);
  const move = (r: Role, by: number) => { const ids = movable.map((x) => x.id), i = ids.indexOf(r.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; void op.run("role.reorder", { role_ids: ids }); };
  const remove = async () => { if (succeeded(await op.run("role.delete", { role_ids: picked }, phrase))) { setPicked([]); setDeleting(false); } };
  return <Panel title="Roles" flush action={<div className="flex gap-2">{picked.length > 0 && <Button tone="danger" disabled={!!noDelete} icon={<Trash2 size={14} />} onClick={() => { setPhrase(""); setDeleting(true); }}>{`Delete ${picked.length}`}</Button>}<Button tone="primary" icon={<Plus size={14} />} disabled={!!blocked} onClick={() => setEditing(null)}>New role</Button></div>}>
    {blocked && <div className="p-4"><Note>{blocked}</Note></div>}
    <ul className="m-0 list-none divide-y divide-line p-0">{roles.map((r) => { const i = movable.indexOf(r); return <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
      <Checkbox label={<span className="sr-only">Select {r.name}</span>} disabled={!!r.blocked || r.is_default || !!noDelete} checked={picked.includes(r.id)} onChange={(on) => setPicked(on ? [...picked, r.id].slice(0, 25) : picked.filter((x) => x !== r.id))} />
      <span aria-hidden className="size-3 shrink-0 rounded-full border border-line-strong" style={{ background: r.color ? hex(r.color) : "transparent" }} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.name}</span><span className="num block truncate text-[12px] text-mute">{summary(r.permissions)} · {r.id}</span></span>
      <span className="num text-mute max-sm:hidden">{r.members == null ? "" : `${count(r.members)} members`}</span>{r.blocked && <span title={r.blocked} className="inline-flex items-center gap-1 text-[12px] text-mute"><Lock size={13} /><span className="max-w-52 truncate max-md:hidden">{r.blocked}</span></span>}
      {i >= 0 && <><IconButton label="Move up" disabled={!!blocked || op.busy || i === 0} onClick={() => move(r, -1)}><ArrowUp size={15} /></IconButton><IconButton label="Move down" disabled={!!blocked || op.busy || i === movable.length - 1} onClick={() => move(r, 1)}><ArrowDown size={15} /></IconButton></>}
      <Button disabled={!!blocked || (!!r.blocked && !r.is_default)} onClick={() => setEditing(r)}>Edit</Button></li>; })}</ul>
    {editing !== undefined && <Editor role={editing} onClose={() => setEditing(undefined)} />}
    <Modal open={deleting} title="Delete roles" onClose={() => setDeleting(false)} footer={<><Button onClick={() => setDeleting(false)}>Cancel</Button><Button tone="danger" busy={op.busy} disabled={phrase !== server.name} onClick={remove}>Delete these roles</Button></>}>
      <div className="grid gap-4"><p className="m-0">A backup is made first. Members lose these roles:</p><ul className="m-0 pl-5">{picked.map((id) => <li key={id}>{live.roles.find((r) => r.id === id)?.name}</li>)}</ul><ConfirmPhrase phrase={server.name} value={phrase} onChange={setPhrase} /></div></Modal>
  </Panel>;
}
