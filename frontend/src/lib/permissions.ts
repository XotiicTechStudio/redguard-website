/** Discord's permission bits. BigInt, because they no longer fit in a JavaScript number. */
export const DISCORD_PERMISSIONS: { group: string; items: [string, number][] }[] = [
  { group: "General", items: [["Administrator", 3], ["View Channels", 10], ["Manage Server", 5], ["Manage Roles", 28], ["Manage Channels", 4], ["View Audit Log", 7],
    ["Manage Webhooks", 29], ["Manage Expressions", 30], ["Create Invite", 0], ["Change Nickname", 26], ["Manage Nicknames", 27]] },
  { group: "Moderation", items: [["Kick Members", 1], ["Ban Members", 2], ["Time Out Members", 40], ["Manage Messages", 13], ["Manage Threads", 34], ["Mention Everyone", 17]] },
  { group: "Text", items: [["Send Messages", 11], ["Send Messages in Threads", 38], ["Create Public Threads", 35], ["Create Private Threads", 36], ["Embed Links", 14],
    ["Attach Files", 15], ["Read Message History", 16], ["Add Reactions", 6], ["Use External Emoji", 18], ["Use Application Commands", 31]] },
  { group: "Voice", items: [["Connect", 20], ["Speak", 21], ["Video", 9], ["Mute Members", 22], ["Deafen Members", 23], ["Move Members", 24], ["Use Voice Activity", 25], ["Priority Speaker", 8]] },
];
export const bit = (index: number) => 1n << BigInt(index);
export const ADMINISTRATOR = bit(3);
export const has = (permissions: string | bigint, index: number) => {
  const value = BigInt(permissions);
  return (value & ADMINISTRATOR) !== 0n || (value & bit(index)) !== 0n;
};
export const CHANNEL_PERMISSIONS = DISCORD_PERMISSIONS.map((g) => ({
  ...g, items: g.items.filter(([, b]) => [0, 4, 6, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 25, 28, 29, 31, 34, 35, 36, 38].includes(b)),
})).filter((g) => g.items.length);

export function summary(permissions: string): string {
  const value = BigInt(permissions);
  if (value & ADMINISTRATOR) return "Administrator";
  const names = DISCORD_PERMISSIONS.flatMap((g) => g.items).filter(([, b]) => value & bit(b)).map(([n]) => n);
  const strong = names.filter((n) => /Manage|Kick|Ban|Time Out|Mention/.test(n));
  if (!names.length) return "No extra permissions";
  return strong.length ? strong.slice(0, 3).join(", ") + (strong.length > 3 ? ` +${strong.length - 3}` : "") : `${names.length} basic permission${names.length > 1 ? "s" : ""}`;
}

/** Names that only Discord's text channels rewrite. The preview shows what Discord will really store. */
export const channelName = (name: string, type: string) => type === "text" || type === "announcement" || type === "forum"
  ? name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/g, "").replace(/-{2,}/g, "-") : name.trim();
