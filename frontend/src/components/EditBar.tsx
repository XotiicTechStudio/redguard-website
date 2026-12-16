import { Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, setCsrf } from "../lib/api";
import { useSite } from "../lib/site";
import type { Me } from "../lib/types";

/** Only on /?edit, and only for the signed-in owner. The server checks every change again. */
export function EditBar() {
  const { editing, setEditing } = useSite(), [owner, setOwner] = useState(false);
  useEffect(() => {
    api<Me>("/api/auth/me").then((me) => { if (me.is_owner) { setCsrf(me.csrf_token); setOwner(true); setEditing(true); } }, () => {});
    return () => setEditing(false);
  }, [setEditing]);
  if (!owner) return null;
  return <div className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-hot bg-ink px-4 py-3">
    <span className="inline-flex items-center gap-2"><Pencil size={15} className="text-hot" aria-hidden />{editing ? "Click any outlined text to change it. Everyone sees it right away." : "Editing is paused, so links and buttons work again."}</span>
    <button type="button" onClick={() => setEditing(!editing)} className="min-h-9 rounded-md border border-line-strong px-3 font-semibold hover:border-hot">{editing ? "Pause" : "Edit"}</button>
    <Link to="/admin/look" className="min-h-9 content-center font-semibold underline decoration-blood underline-offset-4">Done</Link></div>;
}
