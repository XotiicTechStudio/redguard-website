import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api, errorText } from "./api";
import { asset } from "./asset";

export interface Site { texts: Record<string, string>; colors: Record<string, string>; images: Record<string, string>; version: string }
const EMPTY: Site = { texts: {}, colors: {}, images: {}, version: "" };
const CACHE = "redguard:site";
export const COLORS: Record<string, [label: string, original: string]> = {
  ink: ["Background", "#080506"], pit: ["Second background", "#120609"], panel: ["Panels", "#1b090d"], raised: ["Highlighted rows", "#240c12"], line: ["Lines", "#351016"],
  "line-strong": ["Strong lines", "#5a1a24"], crimson: ["Dark accent", "#8b0000"], blood: ["Buttons", "#c00020"], hot: ["Bright accent", "#ff1738"], mute: ["Quiet text", "#a58d92"], bone: ["Text", "#f5edef"],
};

/** Every text on the site is looked up by itself, so anything can be renamed and the same word changes everywhere. */
export function textKey(text: string): string {
  let hash = 5381;
  for (const c of text) hash = (hash * 33 + c.codePointAt(0)!) >>> 0;
  return `t.${text.replace(/[^A-Za-z0-9]+/g, "").slice(0, 36)}.${hash.toString(36)}`;
}

interface Context { site: Site; editing: boolean; setEditing: (on: boolean) => void; save: (change: Partial<Record<"texts" | "colors" | "images", Record<string, string | null>>>) => Promise<void>; t: (text: string) => string }
const SiteContext = createContext<Context>({ site: EMPTY, editing: false, setEditing: () => {}, save: async () => {}, t: (x) => x });
export const useSite = () => useContext(SiteContext);
export const applyColors = (colors: Record<string, string>) =>
  Object.keys(COLORS).forEach((k) => colors[k] ? document.documentElement.style.setProperty(`--color-${k}`, colors[k]) : document.documentElement.style.removeProperty(`--color-${k}`));
const cached = (): Site => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(CACHE) ?? "{}") }; } catch { return EMPTY; } };

/** A text the owner can change. In edit mode it gets an outline, and a click opens the editor instead of doing what it normally does. */
export function T({ children }: { children: string }) {
  const { t, editing } = useSite();
  return editing ? <span data-text={children} className="cursor-text rounded-sm outline-1 outline-dashed outline-offset-2 outline-hot hover:bg-hot/25">{t(children)}</span> : <>{t(children)}</>;
}
/** For shared components: plain words become editable, names and numbers stay as they are. */
export const label = (node: ReactNode): ReactNode => typeof node === "string" && node.length < 400 && /[A-Za-z]/.test(node) && !/\d/.test(node) ? <T>{node}</T> : node;

function Editor({ original, at, close }: { original: string; at: DOMRect; close: () => void }) {
  const { t, save } = useSite(), box = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(t(original)), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", away); return () => document.removeEventListener("pointerdown", away);
  }, [close]);
  const store = async (text: string | null) => {
    setBusy(true);
    try { await save({ texts: { [textKey(original)]: text && text.trim() !== original ? text.trim() : null } }); close(); } catch (e) { setProblem(errorText(e)); setBusy(false); }
  };
  const width = Math.min(340, innerWidth - 24), below = at.bottom + 190 < innerHeight;
  return <div ref={box} role="dialog" aria-label="Change this text" data-editor className="fixed z-[70] rounded-md border border-hot bg-[#1b090d] p-3 text-[14px] text-[#f5edef] shadow-2xl"
    style={{ width, left: Math.max(12, Math.min(at.left, innerWidth - width - 12)), ...(below ? { top: at.bottom + 8 } : { bottom: Math.max(12, innerHeight - at.top + 8) }), fontFamily: "Inter, sans-serif", textTransform: "none", letterSpacing: 0 }}>
    <textarea autoFocus aria-label="New text" rows={value.length > 40 ? 3 : 1} maxLength={600} className="field resize-none" value={value} onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => { if (e.key === "Escape") close(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void store(value); } }} />
    {problem && <p role="alert" className="mb-0 mt-2 text-[#ff8093]">{problem}</p>}
    <div className="mt-2 flex items-center gap-2"><button type="button" disabled={busy} onClick={() => store(value)} className="min-h-9 rounded-md bg-[#c00020] px-4 font-semibold text-white hover:bg-[#ff1738] disabled:opacity-50">Save</button>
      <button type="button" onClick={close} className="min-h-9 rounded-md px-3 text-[#a58d92] hover:text-white">Cancel</button>
      {t(original) !== original && <button type="button" disabled={busy} onClick={() => store(null)} className="ml-auto min-h-9 px-2 text-[#a58d92] underline underline-offset-4 hover:text-white">Original</button>}</div>
  </div>;
}

export function SiteProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const { data: site = EMPTY } = useQuery({ queryKey: ["site"], queryFn: () => api<Site>("/api/public/site"), placeholderData: cached, staleTime: 300_000 });
  const [editing, setEditing] = useState(false), [target, setTarget] = useState<{ original: string; at: DOMRect } | null>(null);
  useLayoutEffect(() => { applyColors(site.colors); if (site.version) try { localStorage.setItem(CACHE, JSON.stringify(site)); } catch { /* storage is off */ } }, [site]);
  const t = useCallback((text: string) => site.texts[textKey(text)] ?? text, [site.texts]);
  const save = useCallback<Context["save"]>(async (change) => { client.setQueryData(["site"], await api<Site>("/api/owner/site", { method: "PUT", body: change })); }, [client]);

  useEffect(() => {
    if (!editing) { setTarget(null); return; }
    const click = (e: MouseEvent) => {                    // before buttons and links see it
      const el = (e.target as Element).closest<HTMLElement>("[data-text]");
      if (!el) return;
      e.preventDefault(); e.stopPropagation();
      setTarget({ original: el.dataset.text!, at: el.getBoundingClientRect() });
    };
    document.addEventListener("click", click, true); return () => document.removeEventListener("click", click, true);
  }, [editing]);
  const value = useMemo(() => ({ site, editing, setEditing, save, t }), [site, editing, save, t]);
  const host = document.querySelector("dialog[open]") ?? document.body;
  return <SiteContext.Provider value={value}>{children}
    {target && createPortal(<Editor key={target.original} {...target} close={() => setTarget(null)} />, host)}</SiteContext.Provider>;
}
/** The owner's own logo or banner, or the original one. */
export const brand = (site: Site, which: "logo" | "banner", small = false) => site.images[which] ?? asset(which === "logo" ? "brand/mark.webp" : small ? "brand/banner-900.webp" : "brand/banner.webp");
/** A page heading the owner can rename. */
export const Title = ({ children, className = "" }: { children: string; className?: string }) => <h1 className={`m-0 text-xl font-semibold ${className}`}><T>{children}</T></h1>;
