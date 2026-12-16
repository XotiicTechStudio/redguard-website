import { useState } from "react";
import { ImagePicker } from "../components/ImagePicker";
import { Button, Field, Note, Panel } from "../components/ui";
import type { Upload } from "../lib/api";
import { succeeded } from "../lib/operation";
import { useBlocked, useControl } from "./context";

const LEVELS = ["None", "Verified email", "Registered for 5 minutes", "Member for 10 minutes", "Verified phone"], FILTER = ["Off", "Members without a role", "Everyone"];
export function Settings() {
  const { live, op } = useControl(), blocked = useBlocked("server.settings", 5), old = live.settings;
  const [edit, setEdit] = useState<Partial<typeof old>>({}), [icon, setIcon] = useState<Upload | null>(null), [drop, setDrop] = useState(false);
  const now = { ...old, ...edit }, changed = Object.fromEntries(Object.entries(edit).filter(([k, v]) => v !== old[k as keyof typeof old]));
  const set = (k: keyof typeof old, v: unknown) => setEdit({ ...edit, [k]: v }), dirty = Object.keys(changed).length > 0 || !!icon || drop;
  const save = async () => { if (succeeded(await op.run("server.update", { ...changed, ...(icon ? { icon_media_id: icon.id } : drop ? { remove_icon: true } : {}) }))) { setEdit({}); setIcon(null); setDrop(false); } };
  const list = (k: "verification_level" | "explicit_content_filter" | "default_notifications", label: string, names: string[]) => <Field label={label}>{(id) => <select id={id} className="field" value={now[k]} onChange={(e) => set(k, Number(e.target.value))}>{names.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>}</Field>;
  const channel = (k: "afk_channel_id" | "system_channel_id", label: string, type: string) => <Field label={label}>{(id) => <select id={id} className="field" value={now[k] ?? ""} onChange={(e) => set(k, e.target.value || null)}><option value="">None</option>{live.channels.filter((c) => c.type === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}</Field>;
  return <Panel title="Server settings">{blocked && <div className="mb-4"><Note>{blocked}</Note></div>}<fieldset disabled={!!blocked || op.busy} className="m-0 grid gap-5 border-0 p-0 md:grid-cols-2">
    <Field label="Server name" hint={`${now.name.length}/100`}>{(id) => <input id={id} className="field" maxLength={100} value={now.name} onChange={(e) => set("name", e.target.value)} />}</Field>
    <Field label="Server icon" hint="PNG, JPG, GIF or WebP, up to 8 MB">{() => <ImagePicker purpose="icon" label="Drop an icon here or choose one" value={icon?.url ?? (drop ? null : live.icon_url)} onChange={(u) => { setIcon(u); setDrop(!u && !!live.icon_url); }} />}</Field>
    <Field label="Description" hint={live.community ? `${(now.description ?? "").length}/300` : "Community servers only"} className="md:col-span-2">{(id) => <textarea id={id} disabled={!live.community} className="field" maxLength={300} value={now.description ?? ""} onChange={(e) => set("description", e.target.value || null)} />}</Field>
    {list("verification_level", "Who may write", LEVELS)}{list("explicit_content_filter", "Scan images from", FILTER)}{list("default_notifications", "Notify members about", ["All messages", "Only mentions"])}{channel("system_channel_id", "Welcome messages go to", "text")}{channel("afk_channel_id", "Inactive voice channel", "voice")}
    <Field label="Inactive after">{(id) => <select id={id} className="field" value={now.afk_timeout} onChange={(e) => set("afk_timeout", Number(e.target.value))}>{[60, 300, 900, 1800, 3600].map((s) => <option key={s} value={s}>{s / 60} minutes</option>)}</select>}</Field>
    <div className="flex gap-2 md:col-span-2"><Button tone="primary" busy={op.busy} disabled={!dirty || now.name.trim().length < 2} onClick={save}>Save settings</Button>{dirty && <Button onClick={() => { setEdit({}); setIcon(null); setDrop(false); }}>Undo changes</Button>}</div></fieldset></Panel>;
}
