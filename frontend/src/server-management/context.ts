import { createContext, useContext } from "react";
import { useAuth } from "../authentication/Auth";
import { DISCORD_PERMISSIONS, has } from "../lib/permissions";
import type { useOperation } from "../lib/operation";
import type { Live, Permission, Server } from "../lib/types";

export interface Control { server: Server; live: Live; op: ReturnType<typeof useOperation> }
export const ControlContext = createContext<Control | null>(null);
export const useControl = () => useContext(ControlContext)!;
const nameOf = (bit: number) => DISCORD_PERMISSIONS.flatMap((g) => g.items).find(([, b]) => b === bit)?.[0];
/** Why something can't be done here, or null. The server and the bot check the same again. */
export function useBlocked(permission: Permission, ...bits: number[]): string | null {
  const { can } = useAuth(), { live } = useControl();
  if (!can(permission)) return "The owner hasn't given you this permission.";
  if (!live.actor.in_server) return "You need to be a member of this server on Discord.";
  const you = bits.find((b) => !live.actor.is_server_owner && !has(live.actor.permissions, b)), bot = bits.find((b) => !has(live.bot.permissions, b));
  return you !== undefined ? `You need "${nameOf(you)}" in this server on Discord.` : bot !== undefined ? `The bot needs "${nameOf(bot)}" in this server.` : null;
}
