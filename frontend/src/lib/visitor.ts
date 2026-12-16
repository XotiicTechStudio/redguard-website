/** The answer to "boy or girl?". It only picks the wording, stays in this browser tab and is never sent anywhere. */
export type Who = "boy" | "girl" | "trouble";
const KEY = "redguard:who";
export function savedWho(): Who | null {
  try { const v = sessionStorage.getItem(KEY); return v === "boy" || v === "girl" || v === "trouble" ? v : null; } catch { return null; }
}
export function saveWho(who: Who | null) {
  try { if (who) sessionStorage.setItem(KEY, who); else sessionStorage.removeItem(KEY); } catch { /* private mode: ask again next time */ }
}
export const headline = (who: Who) => ({
  boy: "Hey! If you're seeing this, you've been a naughty boy.",
  girl: "Hey! If you're seeing this, you've been a naughty girl.",
  trouble: "Hey! If you're seeing this, you've been nothing but trouble.",
})[who];
export const SAVED_LINES = ["Oh dear. Someone's in trouble.", "Look what we found.", "You weren't supposed to end up here.", "HAHAHA! Welcome, troublemaker.", "Someone's been a little naughty."];
