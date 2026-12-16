import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button, Note } from "../components/ui";
import { api } from "../lib/api";
import { dateTime } from "../lib/format";
import type { Backup } from "../lib/types";
import { AutoSetup } from "./AutoSetup";
import { Restore } from "./Backups";
import { useBlocked, useControl } from "./context";

export function FreshStart() {
  const { live, server, op } = useControl(), rights = useBlocked("channels.delete", 5, 4, 28), noRestore = useBlocked("backups.restore", 5, 4, 28), [restore, setRestore] = useState<Backup | null>(null);
  const blocked = rights ?? (live.actor.is_server_owner ? null : "Only the owner of this Discord server can clear it.");
  const { data } = useQuery({ queryKey: ["backups", server.id], queryFn: () => api<Backup[]>(`/api/servers/${server.id}/backups`) });
  const saved = data?.find((b) => b.label === "Before a fresh start");
  return <div className="grid gap-5">{blocked && <Note>{blocked}</Note>}
    {saved && <section className="panel flex flex-wrap items-center gap-4 p-4"><div className="min-w-0 flex-1"><h2 className="m-0 text-[15px] font-semibold">Your old server is saved</h2><p className="num m-0 text-mute">{dateTime(saved.created_at)}, {saved.channel_count} channels, {saved.role_count} roles{noRestore ? `. ${noRestore}` : ""}</p></div>
      <Button tone="primary" icon={<RotateCcw size={14} />} disabled={!!noRestore || op.busy} onClick={() => setRestore(saved)}>Restore everything</Button></section>}
    <AutoSetup key={`fresh-${server.id}`} fresh blocked={blocked} />
    {restore && <Restore backup={restore} onClose={() => setRestore(null)} />}</div>;
}
