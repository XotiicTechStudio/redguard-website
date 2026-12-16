import { useState } from "react";
import { Button, ErrorBox, Field, Modal, useToast } from "../components/ui";
import { api, errorText } from "../lib/api";
import { PasswordInput } from "../pages/Login";

export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [old, setOld] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), toast = useToast();
  const save = async () => {
    setBusy(true); setProblem("");
    try { await api("/api/auth/change-password", { method: "POST", body: { current: old, password: next } }); toast("Password changed. Your other sessions were signed out.", "good"); setOld(""); setNext(""); setAgain(""); onClose(); } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
  };
  return <Modal open={open} title="Change your password" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" busy={busy} disabled={!old || next.length < 16 || next !== again} onClick={save}>Change password</Button></>}><div className="grid gap-4"><Field label="Current password">{(id) => <PasswordInput id={id} value={old} onChange={setOld} autoComplete="current-password" />}</Field><Field label="New password" hint={`${next.length} of 16 or more`}>{(id) => <PasswordInput id={id} value={next} onChange={setNext} autoComplete="new-password" />}</Field><Field label="Type it again" error={again && again !== next ? "The two don't match." : null}>{(id) => <PasswordInput id={id} value={again} onChange={setAgain} autoComplete="new-password" />}</Field>{problem && <ErrorBox text={problem} />}</div></Modal>;
}
