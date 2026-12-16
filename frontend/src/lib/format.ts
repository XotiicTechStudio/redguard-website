const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const full = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium" });
const day = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const whole = new Intl.NumberFormat("en");

export const count = (value: number | null | undefined) => value == null ? "–" : whole.format(value);
export const dateTime = (iso: string | null | undefined) => iso ? full.format(new Date(iso)) : "–";
export const dateOnly = (iso: string) => day.format(new Date(iso));

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const)
    if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit);
  return Math.abs(seconds) < 10 ? "just now" : relative.format(seconds, "second");
}

export function uptime(since: string | null, now: number): string {
  if (!since) return "–";
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}

export const duration = (ms: number | null) => ms == null ? "–" : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)}m ${Math.round(ms / 1000) % 60}s`;
export const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
export const hex = (color: number) => `#${color.toString(16).padStart(6, "0").toUpperCase()}`;

const ACTION_NAMES: Record<string, string> = {
  "server.update": "Server settings updated", "server.reset": "Server cleared for a fresh start", "channel.create": "Channel created", "channel.bulk_create": "Channels created", "channel.edit": "Channel updated",
  "channel.permissions": "Channel permissions updated", "channel.reorder": "Channels reordered", "channel.delete": "Channels deleted",
  "channel.protection": "Channel protection changed", "role.create": "Role created", "role.edit": "Role updated", "role.reorder": "Roles reordered",
  "role.delete": "Roles deleted", "message.send": "Message sent", "message.schedule": "Message scheduled", "message.schedule_cancel": "Schedule cancelled",
  "message.schedule_missed": "Scheduled message missed", "invite.create": "Invitation created", "invite.revoke": "Invitation revoked",
  "backup.create": "Backup created", "backup.restore": "Backup restored", "backup.download": "Backup downloaded", "server.detected": "Server detected",
  "server.removed": "Server disconnected", "bot.connected": "Bot connected", "bot.disconnected": "Bot disconnected", "bot.resumed": "Bot reconnected",
  "bot.stopped": "Bot stopped", "auth.login": "Signed in", "auth.logout": "Signed out", "auth.denied": "Sign-in refused", "auth.session_revoked": "Session revoked",
  "admin.add": "Administrator added", "admin.update": "Administrator updated", "admin.remove": "Administrator removed", "logs.export": "Activity exported",
  "review.moderate": "Review moderated", "review.delete": "Review deleted", "wall.propose": "Naughty List entry drafted", "wall.publish": "Naughty List entry published",
  "wall.remove": "Naughty List entry removed", "system.migration": "Database updated",
};
export function actionName(type: string): string {
  if (ACTION_NAMES[type]) return ACTION_NAMES[type];
  const words = (type.startsWith("moderation.") ? `/${type.slice(11)} used` : type.replace(/[._]/g, " "));
  return words[0] === "/" ? words : words[0].toUpperCase() + words.slice(1);
}
