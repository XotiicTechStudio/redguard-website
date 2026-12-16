/** The answer to "boy or girl?". It only picks the wording, stays in this browser tab and is never sent anywhere. */
export type Who = "boy" | "girl";
const KEY = "redguard:who";
export function savedWho(): Who | null {
  try { const v = sessionStorage.getItem(KEY); return v === "boy" || v === "girl" ? v : null; } catch { return null; }
}
export function saveWho(who: Who | null) {
  try { if (who) sessionStorage.setItem(KEY, who); else sessionStorage.removeItem(KEY); } catch { /* private mode: ask again next time */ }
}
export const HEADLINES: Record<Who, string> = {
  boy: "Hey! If you're seeing this, you've been a naughty boy.",
  girl: "Hey! If you're seeing this, you've been a naughty girl.",
};
