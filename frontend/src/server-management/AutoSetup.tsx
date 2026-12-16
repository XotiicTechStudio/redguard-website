import { Check, Loader2, Minus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ImagePicker } from "../components/ImagePicker";
import { Button, Checkbox, ConfirmPhrase, Field, IconButton, Note, Panel, Toggle } from "../components/ui";
import { api, type Upload } from "../lib/api";
import { channelName } from "../lib/permissions";
import type { Activity, ChannelType, Live } from "../lib/types";
import { useBlocked, useControl } from "./context";

type Kind = "text" | "voice" | "category";
interface Planned { name: string; type: Kind; parent: string | null }
interface Step { key: string; label: string; skip?: boolean; action: string; params: () => Record<string, unknown>; after?: (row: Activity) => void | Promise<void>; confirm?: string }
type State = "busy" | "done" | "failed";

const TEMPLATES: Record<string, { channels: string; roles: { name: string; color: string }[] }> = {
  Community: { channels: "Information:\nrules\nannouncements\nCommunity:\ngeneral\nmemes\nbot commands\nVoice:\nvoice Lounge\nvoice Music", roles: [{ name: "Moderator", color: "#c00020" }, { name: "Member", color: "#a58d92" }] },
  Gaming: { channels: "Information:\nrules\nnews\nGaming:\ngeneral\nclips\nfind a team\nVoice:\nvoice Squad 1\nvoice Squad 2\nvoice Away", roles: [{ name: "Moderator", color: "#c00020" }, { name: "Team Captain", color: "#e0a030" }, { name: "Player", color: "#4f8fd0" }] },
  Shop: { channels: "Start here:\nrules\nhow to buy\nShop:\nproducts\nreviews\nHelp:\nquestions\nvoice Support", roles: [{ name: "Staff", color: "#c00020" }, { name: "Customer", color: "#3fae6a" }] },
};

/** "Information:" starts a category, "voice Lounge" is a voice channel, anything else is a text channel. */
function read(text: string): Planned[] {
  let parent: string | null = null;
  return text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 50).map((line) => {
    if (line.endsWith(":")) { parent = channelName(line.slice(0, -1), "category"); return { name: parent, type: "category" as const, parent: null }; }
    const voice = /^voice\s+/i.test(line), type = voice ? "voice" as const : "text" as const;
    return { name: channelName(line.replace(/^voice\s+/i, ""), type), type, parent };
  }).filter((c) => c.name);
}

const FORCED = ["Rules channel", "Community updates channel", "Safety alerts channel"];
/** With `fresh`, everything is saved and cleared before the form is carried out. */
export function AutoSetup({ fresh = false, blocked: noClear = null }: { fresh?: boolean; blocked?: string | null }) {
  const { server, live, op } = useControl();
  const no = { backup: useBlocked("backups.create", 5), settings: useBlocked("server.settings", 5), roles: useBlocked("roles.manage", 28), channels: useBlocked("channels.manage", 4), message: useBlocked("messages.send", 11), invite: useBlocked("invites.manage", 0) };
  const [name, setName] = useState(live.settings.name), [icon, setIcon] = useState<Upload | null>(null), [roles, setRoles] = useState<{ name: string; color: string }[]>([]), [channels, setChannels] = useState("");
  const [title, setTitle] = useState(""), [text, setText] = useState(""), [where, setWhere] = useState(""), [invite, setInvite] = useState(true);
  const [state, setState] = useState<Record<string, State>>({}), [errors, setErrors] = useState<Record<string, string>>({}), [running, setRunning] = useState(false);
  const here = useRef(true), stop = useRef(false), ids = useRef<Record<string, string>>({}), starts = useRef<number[]>([]);
  const [phrase, setPhrase] = useState(""), [clearRoles, setClearRoles] = useState(true), [frozen, setFrozen] = useState<Live | null>(null);
  const was = frozen ?? live;            // while it runs, the list keeps describing the server as it was at the start
  const stays = was.channels.filter((c) => server.protected_channel_ids.includes(c.id) || (c.protected && FORCED.includes(c.protected)));
  const left = fresh ? stays : was.channels, leftRoles = fresh && clearRoles ? was.roles.filter((r) => r.blocked) : was.roles;
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const same = (name: string, type: ChannelType) => left.find((c) => (c.type === type || (type === "text" && c.type === "announcement")) && c.name.toLowerCase() === name.toLowerCase());
  const plan = read(channels), texts = plan.filter((c) => c.type === "text"), existing = left.filter((c) => c.type === "text" || c.type === "announcement");
  const starter = fresh && !texts.length;
  const options = [...(starter ? ["general"] : []), ...texts.filter((c) => !existing.some((e) => e.name === c.name)).map((c) => c.name), ...existing.map((c) => c.name)];
  const target = options.includes(where) ? where : options[0], find = (name: string, type: Kind) => ids.current[`${type}:${name}`] ?? same(name, type)?.id;

  const steps: Step[] = [];
  if (!no.settings && name.trim().length >= 2 && (name.trim() !== live.settings.name || icon)) steps.push({ key: `settings:${name}:${icon?.id}`, label: icon ? "Set the name and icon" : `Rename the server to ${name.trim()}`, action: "server.update", params: () => ({ ...(name.trim() !== live.settings.name ? { name: name.trim() } : {}), ...(icon ? { icon_media_id: icon.id } : {}) }) });
  if (!no.roles) roles.filter((r) => r.name.trim()).forEach((r) => steps.push({ key: `role:${r.name.trim().toLowerCase()}`, label: `Create the role ${r.name.trim()}`, skip: leftRoles.some((x) => x.name.toLowerCase() === r.name.trim().toLowerCase()), action: "role.create", params: () => ({ name: r.name.trim(), color: parseInt(r.color.slice(1), 16), permissions: "0" }) }));
  if (!no.channels) plan.forEach((c) => steps.push({ key: `${c.type}:${c.name}`, label: `Create ${c.type === "category" ? "the category" : c.type === "voice" ? "the voice channel" : "the channel"} ${c.name}`, skip: !!same(c.name, c.type), action: "channel.create",
    params: () => { const parent = c.parent ? find(c.parent, "category") : null; if (c.parent && !parent) throw new Error(`The category ${c.parent} is missing.`); return { name: c.name, type: c.type, parent_id: parent ?? null }; }, after: (row) => { if (row.target_resource_id) ids.current[`${c.type}:${c.name}`] = row.target_resource_id; } }));
  const channelId = () => { const id = target && find(target, "text"); if (!id) throw new Error("There is no channel for it."); return id; };
  if (!no.message && target && (title.trim() || text.trim())) steps.push({ key: `message:${target}:${title}:${text}`, label: `Post your message in ${target}`, action: "message.send", params: () => ({ channel_id: channelId(), embed: { ...(title.trim() ? { title: title.trim() } : {}), ...(text.trim() ? { description: text.trim() } : {}), color: 0xc00020 }, quantity: 1 }) });
  if (!no.invite && invite && target) steps.push({ key: "invite", label: "Create an invitation that never expires", action: "invite.create", params: () => ({ channel_id: channelId(), max_age: 0, max_uses: 0, temporary: false }) });
  const unique = steps.filter((s, i) => steps.findIndex((x) => x.key === s.key) === i);
  if (fresh) unique.unshift({ key: "clear", label: `Save everything, then delete ${was.channels.length - stays.length} channels${clearRoles ? ` and ${was.roles.filter((r) => !r.blocked && !r.is_default).length} roles` : ""}`, action: "server.reset", confirm: server.name, params: () => ({ roles: clearRoles, starter }),
    after: async () => { const now = await api<Live>(`/api/servers/${server.id}/live`); ids.current = Object.fromEntries(now.channels.map((c) => [`${c.type === "announcement" ? "text" : c.type}:${c.name}`, c.id])); } });
  else if (unique.length && !no.backup) unique.unshift({ key: "backup", label: "Make a backup first", action: "backup.create", params: () => ({ label: "Before auto setup" }) });
  const open = unique.filter((s) => state[s.key] !== "done" && !(s.skip && !state[s.key])), failed = open.some((s) => state[s.key] === "failed");

  const go = async () => {
    setRunning(true); setErrors({}); stop.current = false;
    if (!frozen) setFrozen(live);
    if (target) setWhere(target);                                                         // new channels must not change the choice halfway
    for (const step of open) {
      if (!here.current || stop.current) break;
      const recent = starts.current.filter((t) => Date.now() - t < 61_000);             // the website allows 60 changes a minute
      if (recent.length >= 50) await new Promise((r) => setTimeout(r, 61_000 - (Date.now() - recent[0])));
      if (!here.current || stop.current) break;
      starts.current = [...recent, Date.now()];
      setState((s) => ({ ...s, [step.key]: "busy" }));
      let problem = "It didn't work.", row: Activity | null = null;
      try { row = await op.run(step.action, step.params(), step.confirm, (t) => { problem = t; }); } catch (e) { problem = e instanceof Error ? e.message : problem; }
      let ok = row?.status === "completed";
      if (ok) try { await step.after?.(row!); } catch { ok = step.key === "clear"; }
      if (!ok) setErrors((e) => ({ ...e, [step.key]: problem }));
      setState((s) => ({ ...s, [step.key]: ok ? "done" : "failed" }));
      if (!ok && (step.key === "backup" || step.key === "clear")) break;                                           // never change anything without the backup
    }
    setRunning(false);
  };
  const finished = unique.length > 0 && !open.length && Object.keys(state).length > 0;
  const blocked = [["name and icon", no.settings], ["roles", no.roles], ["channels", no.channels], ["message", no.message], ["invitation", no.invite]].filter(([, why]) => why);

  return <div className="grid items-start gap-5 xl:grid-cols-[1fr_24rem]"><Panel title={fresh ? "Start over with" : "Fill this in"}><fieldset disabled={running || !!noClear} className="m-0 grid gap-6 border-0 p-0">
    <p className="m-0 text-mute">{fresh ? "Fill in what the empty server should get. Leave it all blank to only clear it." : "Leave out anything you don't need. Nothing that already exists is deleted."}</p>
    {blocked.map(([what, why]) => <Note key={what}>Skipped, {what}: {why}</Note>)}
    <div className="flex flex-wrap items-center gap-2"><span className="label mr-1">Start from</span>{Object.entries(TEMPLATES).map(([k, t]) => <Button key={k} onClick={() => { setChannels(t.channels); setRoles(t.roles); }}>{k}</Button>)}</div>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Server name">{(id) => <input id={id} className="field" maxLength={100} disabled={!!no.settings} value={name} onChange={(e) => setName(e.target.value)} />}</Field><Field label="Server icon">{() => <ImagePicker purpose="icon" label="Choose an icon" value={icon?.url ?? live.icon_url} onChange={setIcon} />}</Field></div>
    <Field label="Channels, one per line" hint={`${plan.length}/50`}>{(id) => <><textarea id={id} className="field min-h-56" disabled={!!no.channels} value={channels} onChange={(e) => setChannels(e.target.value)} placeholder={"Information:\nrules\nannouncements\nVoice:\nvoice Lounge"} /><span className="text-[12px] text-mute">End a line with : to make a category. Start it with "voice" for a voice channel.</span></>}</Field>
    <div className="grid gap-2"><div className="flex items-center justify-between"><span className="label">Roles</span><Button disabled={!!no.roles || roles.length >= 20} onClick={() => setRoles([...roles, { name: "", color: "#c00020" }])}>Add role</Button></div>
      {roles.map((r, i) => <div key={i} className="flex items-center gap-2"><input type="color" aria-label="Role colour" className="h-9 w-12 bg-transparent" value={r.color} onChange={(e) => setRoles(roles.map((x, n) => n === i ? { ...x, color: e.target.value } : x))} /><input aria-label="Role name" className="field" maxLength={100} value={r.name} onChange={(e) => setRoles(roles.map((x, n) => n === i ? { ...x, name: e.target.value } : x))} /><IconButton label="Remove role" onClick={() => setRoles(roles.filter((_, n) => n !== i))}><X size={15} /></IconButton></div>)}
      <span className="text-[12px] text-mute">New roles start without permissions. Give them some under Roles.</span></div>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Message title">{(id) => <input id={id} className="field" maxLength={256} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Welcome" />}</Field><Field label="Channel for the message and invitation">{(id) => <select id={id} className="field" value={target ?? ""} onChange={(e) => setWhere(e.target.value)}>{options.map((o, i) => <option key={`${o}${i}`} value={o}>{o}</option>)}</select>}</Field><Field label="Message" className="sm:col-span-2">{(id) => <textarea id={id} className="field min-h-24" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Read the rules and have fun." />}</Field></div>
    <Toggle label="Create an invitation" detail="Never expires. You find it under Invitations" checked={invite} onChange={setInvite} /></fieldset></Panel>
    <div className="xl:sticky xl:top-20"><Panel title="This will happen">{!unique.length ? <p className="m-0 text-mute">Fill in the form and the steps show up here.</p> : <ol className="m-0 mb-4 grid max-h-[55vh] list-none gap-2 overflow-y-auto p-0">{unique.map((s) => { const now = state[s.key], skip = s.skip && !now; return <li key={s.key} className="flex gap-2"><span className="mt-0.5 size-4 shrink-0">{now === "done" ? <Check size={16} className="text-good" aria-label="Done" /> : now === "busy" ? <Loader2 size={16} className="animate-spin text-warn" aria-label="Working" /> : now === "failed" ? <X size={16} className="text-hot" aria-label="Failed" /> : <Minus size={16} className="text-mute" aria-hidden />}</span><span className={`min-w-0 break-words ${skip ? "text-mute" : ""}`}>{s.label}{skip && " (already there)"}{errors[s.key] && <span className="block text-hot">{errors[s.key]}</span>}</span></li>; })}</ol>}
      {fresh && !finished && state.clear !== "done" && !noClear && <div className="mb-4 grid gap-3 border-t border-line pt-4"><Checkbox label="Delete the roles too" checked={clearRoles} disabled={running} onChange={setClearRoles} />{stays.length > 0 && <p className="m-0 text-mute">These stay, because Discord needs them or you locked them: {stays.map((c) => c.name).join(", ")}.</p>}<p className="m-0 text-warn">Messages, invitations and webhooks can never be restored. Everything else comes back when you press Restore.</p><ConfirmPhrase phrase={server.name} value={phrase} onChange={setPhrase} /></div>}
      {finished ? <p role="status" className="m-0 font-semibold text-good">All done. {server.name} is set up.</p> : <div className="flex gap-2"><Button tone="primary" busy={running} disabled={!open.length || (op.busy && !running) || !!noClear || (fresh && state.clear !== "done" && phrase !== server.name)} onClick={go}>{failed ? "Try the rest again" : fresh ? "Clear and do it all" : "Do it all"}</Button>{running && <Button onClick={() => { stop.current = true; }}>Stop after this step</Button>}</div>}
      {running && <p className="mb-0 mt-3 text-mute">Stay on this page until it's finished.</p>}</Panel></div></div>;
}
