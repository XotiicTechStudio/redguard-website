import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, Copy, Loader2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { label as words, useSite } from "../lib/site";
import type { Status } from "../lib/types";

type Tone = "primary" | "ghost" | "danger" | "quiet";
const TONES: Record<Tone, string> = {
  primary: "bg-blood text-white border-blood hover:bg-hot hover:border-hot",
  ghost: "bg-transparent text-bone border-line-strong hover:border-hot hover:bg-raised",
  danger: "bg-transparent text-hot border-crimson hover:bg-crimson hover:text-white",
  quiet: "bg-transparent text-mute border-transparent hover:text-bone hover:bg-raised",
};
export function Button({ tone = "ghost", busy, icon, children, className = "", disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; busy?: boolean; icon?: ReactNode }) {
  return (
    <button type="button" {...rest} disabled={disabled || busy}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md border px-3 py-1.5 text-[13px] font-semibold transition-colors disabled:pointer-events-none disabled:opacity-45 ${TONES[tone]} ${className}`}>
      {busy ? <Loader2 size={15} className="animate-spin" aria-hidden /> : icon}{words(children)}
    </button>
  );
}
export function IconButton({ label, children, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} {...rest}
    className={`inline-grid size-9 shrink-0 place-items-center rounded-md text-mute transition-colors hover:bg-raised hover:text-bone disabled:pointer-events-none disabled:opacity-35 ${className}`}>{children}</button>;
}

export const Spinner = ({ label = "Loading" }: { label?: string }) =>
  <span role="status" className="inline-flex items-center gap-2 text-mute"><Loader2 size={16} className="animate-spin" aria-hidden />{label}</span>;
export const Skeleton = ({ className = "" }: { className?: string }) => <div aria-hidden className={`animate-pulse rounded-md bg-raised ${className}`} />;

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return <div role="alert" className="flex items-start gap-3 rounded-md border border-crimson bg-crimson/15 px-3 py-2.5">
    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-hot" aria-hidden /><p className="m-0 min-w-0 flex-1 break-words">{text}</p>
    {onRetry && <button className="font-semibold text-hot hover:underline" onClick={onRetry}>Try again</button>}
  </div>;
}
export const Note = ({ children }: { children: ReactNode }) => <div className="rounded-md border border-line bg-pit px-3 py-2.5 text-mute">{words(children)}</div>;
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="grid place-items-center gap-1 px-4 py-12 text-center"><p className="m-0 font-semibold">{words(title)}</p>{children && <div className="max-w-sm text-mute">{words(children)}</div>}</div>;
}

export function Panel({ title, action, children, className = "", flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return <section className={`panel min-w-0 ${className}`}>
    {title && <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2"><h2 className="m-0 text-[14px] font-semibold">{words(title)}</h2>{action}</header>}
    <div className={flush ? "" : "p-4"}>{children}</div>
  </section>;
}

export function Field({ label, hint, error, children, className = "" }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return <div className={`grid content-start gap-1.5 ${className}`}>
    <label htmlFor={id} className="label flex items-baseline justify-between gap-2"><span>{words(label)}</span>{hint && <span className="num font-normal">{hint}</span>}</label>
    {children(id)}{error && <p className="m-0 text-[12px] text-hot">{error}</p>}
  </div>;
}
export function Toggle({ checked, onChange, label, detail, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: string; detail?: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 text-left disabled:opacity-50">
    <span><span className="block font-medium">{words(label)}</span>{detail && <span className="block text-[12px] text-mute">{words(detail)}</span>}</span>
    <span className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${checked ? "border-blood bg-blood" : "border-line-strong bg-ink"}`}>
      <span className={`absolute top-[2px] size-3.5 rounded-full transition-[left] ${checked ? "left-[18px] bg-white" : "left-[2px] bg-mute"}`} />
    </span>
  </button>;
}
export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (value: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return <label className={`flex items-start gap-2.5 ${disabled ? "opacity-45" : "cursor-pointer"}`}>
    <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className={`mt-[3px] grid size-4 shrink-0 place-items-center rounded-sm border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-hot ${checked ? "border-blood bg-blood" : "border-line-strong bg-ink"}`}>
      {checked && <Check size={12} strokeWidth={3.5} aria-hidden />}</span>
    <span className="min-w-0">{label}</span>
  </label>;
}

export function Modal({ title, open, onClose, children, footer, wide }: { title: string; open: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();      // the browser traps the focus and handles Escape
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  if (!open) return null;
  return <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}
    className={`m-auto max-h-[92dvh] w-[calc(100%-24px)] overflow-hidden rounded-lg border border-line-strong bg-panel p-0 text-bone shadow-2xl backdrop:bg-ink/85 ${wide ? "max-w-3xl" : "max-w-lg"}`}>
    <div className="flex max-h-[92dvh] flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-line py-2 pl-5 pr-3"><h2 className="m-0 text-[15px] font-semibold">{words(title)}</h2><IconButton label="Close" onClick={onClose}><X size={18} /></IconButton></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
    </div>
  </dialog>;
}

/** Destructive actions: type the exact phrase. The server checks it again. */
export function ConfirmPhrase({ phrase, value, onChange }: { phrase: string; value: string; onChange: (v: string) => void }) {
  return <Field label={`Type ${phrase} to confirm`}>{(id) => <input id={id} className="field" autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} placeholder={phrase} />}</Field>;
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { key: T; label: ReactNode }[]; value: T; onChange: (key: T) => void; label: string }) {
  return <div role="tablist" aria-label={label} className="flex gap-0.5 overflow-x-auto border-b border-line [scrollbar-width:none]">
    {tabs.map((t) => <button key={t.key} role="tab" aria-selected={t.key === value} onClick={() => onChange(t.key)}
      className={`relative shrink-0 whitespace-nowrap px-3 py-2.5 text-[13px] font-semibold transition-colors ${t.key === value ? "text-bone" : "text-mute hover:text-bone"}`}>
      {words(t.label)}{t.key === value && <motion.span layoutId={`tab-${label}`} className="absolute inset-x-2 -bottom-px h-0.5 bg-hot" />}
    </button>)}
  </div>;
}

const STATUS: Record<Status, [string, string]> = {
  pending: ["Waiting", "bg-warn"], running: ["Running", "bg-warn"], completed: ["Done", "bg-good"], failed: ["Failed", "bg-hot"],
  rejected: ["Refused", "bg-hot"], cancelled: ["Cancelled", "bg-mute"],
};
export function StatusMark({ status }: { status: Status }) {
  const [label, color] = STATUS[status], { t } = useSite();
  const live = status === "pending" || status === "running";
  return <span className="inline-flex items-center gap-2 whitespace-nowrap">
    <span className="relative grid size-2.5 place-items-center" aria-hidden>
      {live && <span className={`absolute size-2.5 animate-ping rounded-full ${color} opacity-60`} />}
      <motion.span key={status} initial={{ scale: 2.2 }} animate={{ scale: 1 }} className={`size-2 ${status === "failed" || status === "rejected" ? "rotate-45" : "rounded-full"} ${color}`} />
    </span>{t(label)}
  </span>;
}

export function Avatar({ src, name, size = 40 }: { src: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return src && broken !== src
    ? <img src={src} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(src)} className="shrink-0 rounded-md object-cover" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-md border border-line-strong bg-pit font-bold text-mute" style={{ width: size, height: size, fontSize: size * 0.34 }}>{initials}</span>;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const toast = useToast();
  return <Button tone="ghost" icon={done ? <Check size={14} /> : <Copy size={14} />} onClick={async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }
    catch { toast("Your browser didn't allow copying. Select the text instead.", "bad"); }
  }}>{done ? "Copied" : label}</Button>;
}

export function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  if (pages <= 1) return null;
  return <nav aria-label="Pages" className="flex items-center justify-center gap-3">
    <Button disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button><span className="num text-mute">{page} of {pages}</span>
    <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</Button>
  </nav>;
}

// --- toasts ---

type ToastKind = "good" | "bad" | "info";
const ToastContext = createContext<(text: string, kind?: ToastKind) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; text: string; kind: ToastKind }[]>([]);
  const next = useRef(0);
  const show = useCallback((text: string, kind: ToastKind = "info") => {
    const id = ++next.current;
    setItems((old) => [...old.slice(-3), { id, text, kind }]);
    setTimeout(() => setItems((old) => old.filter((t) => t.id !== id)), kind === "bad" ? 8000 : 4500);
  }, []);
  return <ToastContext.Provider value={show}>{children}
    <div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-3 z-50 grid justify-items-end gap-2 sm:left-auto sm:w-96">
      <AnimatePresence>{items.map((t) => <motion.div key={t.id} layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }}
        className={`pointer-events-auto w-full rounded-md border border-l-2 bg-raised px-4 py-3 shadow-xl ${t.kind === "bad" ? "border-crimson border-l-hot" : t.kind === "good" ? "border-line-strong border-l-good" : "border-line-strong border-l-blood"}`}>{t.text}</motion.div>)}</AnimatePresence>
    </div>
  </ToastContext.Provider>;
}

/** Numbers count up to their real value. */
export function Counter({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    const start = performance.now(), first = from.current;
    let frame = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / 700), eased = 1 - (1 - p) ** 3;
      from.current = first + (value - first) * eased;
      setShown(Math.round(from.current));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    // Browsers pause animations in hidden tabs, where the number must still be right.
    if (document.hidden) { from.current = value; setShown(value); } else frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="num">{new Intl.NumberFormat("en").format(shown)}</span>;
}
