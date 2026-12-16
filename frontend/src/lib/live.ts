import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Activity, BotStatus, Overview } from "./types";

type Message = { type: string; entry?: Activity; status?: BotStatus; server_id?: string };
type Listener = (message: Message) => void;

/** One WebSocket per page that reconnects by itself, with growing pauses. */
class Live {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private watchers = new Set<() => void>();
  private retry = 0;
  private timer = 0;
  private users = 0;
  connected = false;
  constructor(private path: string, private onAuthLost?: () => void) {}

  private set(connected: boolean) {
    if (this.connected !== connected) { this.connected = connected; this.watchers.forEach((w) => w()); }
  }
  private open() {
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${this.path}`);
    this.socket = socket;
    socket.onopen = () => {
      // Something may have changed while we were away, so everything is loaded again after a reconnect.
      if (this.retry) this.listeners.forEach((l) => l({ type: "resync" }));
      this.retry = 0;
      this.set(true);
    };
    socket.onmessage = (e) => { const message = JSON.parse(e.data) as Message; if (message.type !== "ping") this.listeners.forEach((l) => l(message)); };
    socket.onclose = (e) => {
      if (this.socket !== socket) return;
      this.set(false);
      if (e.code === 4401) this.onAuthLost?.();
      if (this.users) this.timer = window.setTimeout(() => this.open(), Math.min(20000, 600 * 2 ** this.retry++) * (0.7 + Math.random() * 0.3));
    };
  }
  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    if (this.users++ === 0) { this.retry = 0; this.open(); }
    return () => {
      this.listeners.delete(listener);
      if (--this.users === 0) { clearTimeout(this.timer); const s = this.socket; this.socket = null; s?.close(); this.set(false); }
    };
  };
  watch = (callback: () => void) => { this.watchers.add(callback); return () => { this.watchers.delete(callback); }; };
}

const admin = new Live("/ws/admin", () => window.dispatchEvent(new Event("redguard:auth")));
const visitors = new Live("/ws/public");

export const useConnected = () => useSyncExternalStore(admin.watch, () => admin.connected);

export function useAdminLive() {
  const client = useQueryClient();
  useEffect(() => {
    const pending = new Set<string>();
    let timer = 0;
    // Many events can arrive together, so refetches are collected for a moment.
    const refresh = (...keys: string[]) => {
      keys.forEach((k) => pending.add(k));
      timer ||= window.setTimeout(() => { timer = 0; pending.forEach((k) => client.invalidateQueries({ queryKey: [k] })); pending.clear(); }, 250);
    };
    const stop = admin.subscribe((m) => {
      if (m.type === "bot" && m.status) {
        const status = m.status;
        client.setQueryData<Overview>(["overview"], (old) => old && { ...old, bot: status });
        refresh("notifications");
      } else if (m.type === "activity" && m.entry) {
        const finished = !["pending", "running"].includes(m.entry.status);
        client.setQueryData(["operation-row", m.entry.operation_id], m.entry);
        refresh("activity", ...(finished ? ["operation", "backups", "schedule", "invites", "notifications"] : []));
      } else if (m.type === "servers") refresh("servers", "live", "overview");
      else if (m.type === "stats") refresh("overview", "statistics", "servers");
      else if (m.type === "schedule") refresh("schedule");
      else if (m.type === "wall") refresh("wall");
      else if (m.type === "site") refresh("site");
      else if (m.type === "notification") refresh("notifications", "reviews");
      else if (m.type === "resync") client.invalidateQueries();
    });
    return () => { stop(); clearTimeout(timer); };
  }, [client]);
}

export function usePublicLive() {
  const client = useQueryClient();
  useEffect(() => visitors.subscribe((m) => {
    if (m.type === "reviews" || m.type === "resync") client.invalidateQueries({ queryKey: ["public-reviews"] });
    if (m.type === "wall" || m.type === "resync") client.invalidateQueries({ queryKey: ["public-wall"] });
    if (m.type === "site" || m.type === "resync") client.invalidateQueries({ queryKey: ["site"] });
  }), [client]);
}

/** The current time, updated every `ms`, for uptimes and "5 minutes ago". */
export function useNow(ms = 1000) {
  const [now, set] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}
