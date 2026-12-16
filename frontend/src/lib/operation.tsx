import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useToast } from "../components/ui";
import { api, errorText } from "./api";
import type { Activity } from "./types";

const finished = (row: Activity) => !["pending", "running"].includes(row.status);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Start an operation and follow it until Discord confirmed or refused it. Success is never assumed. */
export function useOperation(serverId: string) {
  const client = useQueryClient(), toast = useToast();
  const [busy, setBusy] = useState(false), [current, setCurrent] = useState<Activity | null>(null);

  const run = useCallback(async (action: string, params: Record<string, unknown>, confirm?: string, quiet?: (problem: string) => void): Promise<Activity | null> => {
    setBusy(true); setCurrent(null);
    try {
      let row = await api<Activity>(`/api/servers/${serverId}/operations`, { method: "POST", body: { action, params, confirm: confirm ?? null, idempotency_key: newKey() } });
      const id = row.operation_id;
      setCurrent(row);
      for (let tick = 1; !finished(row); tick++) {
        await sleep(tick < 20 ? 150 : 500);
        const pushed = client.getQueryData<Activity>(["operation-row", id]);          // arrives over the WebSocket
        if (pushed && (pushed.status !== row.status || pushed.result !== row.result)) { row = pushed; setCurrent(row); }
        else if (tick % 8 === 0) { row = await api<Activity>(`/api/operations/${id}`).catch(() => row); setCurrent(row); }
      }
      ["live", "servers", "backups", "invites", "activity", "overview"].forEach((k) => void client.invalidateQueries({ queryKey: [k] }));
      if (row.status === "completed") { if (!quiet) toast(`${row.result ?? "Done"}.`, "good"); }
      else (quiet ?? ((t: string) => toast(t, "bad")))([row.status === "cancelled" ? "Cancelled." : null, row.error_message, row.result ? `${row.result}.` : null].filter(Boolean).join(" ") || "That didn't work.");
      return row;
    } catch (error) {
      if (quiet) quiet(errorText(error)); else toast(errorText(error), "bad");
      return null;
    } finally { setBusy(false); setCurrent(null); }
  }, [serverId, client, toast]);

  const cancel = useCallback(async () => {
    if (!current) return;
    try { await api(`/api/operations/${current.operation_id}/cancel`, { method: "POST" }); } catch (e) { toast(errorText(e), "bad"); }
  }, [current, toast]);
  return { run, busy, current, cancel };
}
export const succeeded = (row: Activity | null) => row?.status === "completed";
