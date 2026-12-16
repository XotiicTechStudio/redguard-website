import { useQuery } from "@tanstack/react-query";
import { Mail, WandSparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../authentication/Auth";
import { Avatar, Button, ErrorBox, Modal, Note, Skeleton, Tabs, useToast } from "../components/ui";
import { ActivityLog } from "../dashboard/ActivityCenter";
import { api, errorText } from "../lib/api";
import { count, dateTime } from "../lib/format";
import { useOperation } from "../lib/operation";
import { T } from "../lib/site";
import type { Live, Permission, Server } from "../lib/types";
import { AutoSetup } from "./AutoSetup";
import { Backups } from "./Backups";
import { Channels } from "./Channels";
import { ControlContext, useControl } from "./context";
import { FreshStart } from "./FreshStart";
import { Invites } from "./Invites";
import { Messages } from "./Messages";
import { Roles } from "./Roles";
import { Settings } from "./Settings";

type Tab = "overview" | "auto" | "fresh" | "settings" | "channels" | "roles" | "messages" | "invites" | "backups" | "activity";
const TABS: [Tab, string, Permission | null][] = [["overview", "Overview", null], ["auto", "Auto setup", null], ["settings", "Settings", "server.settings"], ["channels", "Channels", null], ["roles", "Roles", null], ["messages", "Messages", "messages.send"],
  ["invites", "Invitations", "invites.manage"], ["backups", "Backups", "backups.create"], ["fresh", "Fresh start", "channels.delete"], ["activity", "History", "logs.view"]];

function Summary() {
  const { server: s, live: l } = useControl(), kinds = (t: string) => l.channels.filter((c) => c.type === t).length;
  const rows: [string, string][] = [["Members", count(l.member_count)], ["Text channels", count(kinds("text"))], ["Voice channels", count(kinds("voice"))], ["Categories", count(kinds("category"))], ["Roles", count(l.roles.length)], ["Boosts", `${l.boosts} (level ${l.boost_level})`],
    ["Operations here", count(s.operations)], ["Protected channels", count(l.channels.filter((c) => c.protected).length)], ["Community server", l.community ? "Yes" : "No"], ["Last backup", dateTime(s.last_backup_at)], ["Created", dateTime(l.created_at)], ["Bot's highest role", l.bot.top_role]];
  return <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line md:grid-cols-4">{rows.map(([k, v]) => <div key={k} className="min-w-0 bg-panel px-4 py-3"><dt className="text-mute"><T>{k}</T></dt><dd className="m-0 truncate text-[16px] font-semibold" title={v}>{v}</dd></div>)}</dl>;
}

function MessageOwner({ server }: { server: Server }) {
  const [open, setOpen] = useState(false), [text, setText] = useState<string | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), toast = useToast();
  const { data } = useQuery({ queryKey: ["owner-message"], queryFn: () => api<{ message: string; link: string }>("/api/owner/owner-message"), enabled: open });
  const send = async () => {
    setBusy(true); setProblem("");
    try { await api(`/api/servers/${server.id}/message-owner`, { method: "POST", body: { message: text ?? data!.message } }); toast("The owner got your message.", "good"); setOpen(false); } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
  };
  return <><Button icon={<Mail size={14} />} onClick={() => setOpen(true)}>Message the owner</Button>
    <Modal open={open} onClose={() => setOpen(false)} title="Message this server's owner" footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button tone="primary" busy={busy} disabled={!data} onClick={send}>Send the message</Button></>}>
      {data ? <div className="grid gap-3"><textarea aria-label="Message" className="field min-h-44" maxLength={1500} value={text ?? data.message} onChange={(e) => setText(e.target.value)} /><p className="m-0 text-mute">The bot sends this as a private message with a button to the front page. {"{owner}"}, {"{server}"} and {"{link}"} are filled in. One message per owner per day.</p>{problem && <ErrorBox text={problem} />}</div> : <Skeleton className="h-40" />}</Modal></>;
}

export function ServerPage() {
  const { id = "", tab = "overview" } = useParams(), navigate = useNavigate(), { can, me } = useAuth(), op = useOperation(id);
  const server = useQuery({ queryKey: ["servers", id], queryFn: () => api<Server>(`/api/servers/${id}`) });
  const live = useQuery({ queryKey: ["live", id], queryFn: () => api<Live>(`/api/servers/${id}/live`), enabled: !!server.data?.connected, retry: 1 });
  const value = useMemo(() => server.data && live.data ? { server: server.data, live: live.data, op } : null, [server.data, live.data, op]);
  if (server.error) return <ErrorBox text={errorText(server.error)} onRetry={() => server.refetch()} />;
  if (!server.data) return <Skeleton className="h-64" />;
  const s = server.data, tabs = TABS.filter(([, , p]) => !p || can(p)), current = (tabs.some(([k]) => k === tab) ? tab : "overview") as Tab;
  return <div className="grid gap-5">
    <header className="flex flex-wrap items-center gap-4"><Avatar src={s.icon_url} name={s.name} size={56} /><div className="min-w-0 flex-1"><h1 className="m-0 truncate text-xl font-semibold">{s.name}</h1><p className="num m-0 text-mute">{s.id}</p></div>{s.connected && current !== "auto" && <Button tone="primary" icon={<WandSparkles size={14} />} onClick={() => navigate(`/admin/servers/${id}/auto`)}>Auto setup</Button>}{me.is_owner && s.connected && <MessageOwner server={s} />}</header>
    <Tabs label="Server" tabs={tabs.map(([key, label]) => ({ key, label }))} value={current} onChange={(t) => navigate(`/admin/servers/${id}/${t}`)} />
    {op.current && <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-warn px-4 py-2.5"><span className="size-2 animate-ping rounded-full bg-warn" aria-hidden /><span className="flex-1">{op.current.result ?? "Waiting for Discord"}</span><Button onClick={op.cancel}>Stop</Button></div>}
    {current === "activity" ? <ActivityLog serverId={id} /> : !s.connected ? <Note>The bot is no longer in this server. Only its history is available.</Note> : live.error && !live.data ? <ErrorBox text={errorText(live.error)} onRetry={() => live.refetch()} /> : !value ? <Skeleton className="h-64" />
      : <ControlContext.Provider value={value}>{current === "overview" ? <Summary /> : current === "auto" ? <AutoSetup /> : current === "fresh" ? <FreshStart /> : current === "settings" ? <Settings /> : current === "channels" ? <Channels /> : current === "roles" ? <Roles /> : current === "messages" ? <Messages /> : current === "invites" ? <Invites /> : <Backups />}</ControlContext.Provider>}
  </div>;
}
