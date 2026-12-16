import { useQuery } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Avatar, Button, ErrorBox, Field, Spinner } from "../components/ui";
import { api, errorText } from "../lib/api";
import { brand, useSite } from "../lib/site";

const PROBLEMS: Record<string, string> = {
  expired: "That sign-in took too long or was already used. Please try again.",
  cancelled: "You cancelled the sign-in on Discord.",
  discord: "Discord didn't answer properly. Please try again in a moment.",
  mismatch: "You signed in to Discord with a different account than the ID you typed.",
  denied: "This Discord account has no access.",
  needs_2fa: "Turn on two-factor authentication in Discord first, then try again.",
};
interface Ticket { username: string; avatar_url: string | null; first_time: boolean; min_length: number }

export function PasswordInput({ id, value, onChange, autoComplete, autoFocus }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false);
  return <div className="relative"><input id={id} type={shown ? "text" : "password"} className="field pr-11 text-[16px]" value={value} maxLength={200} autoComplete={autoComplete} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
    <button type="button" aria-label={shown ? "Hide the password" : "Show the password"} onClick={() => setShown(!shown)} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-mute hover:text-bone">{shown ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>;
}

function PasswordStep() {
  const navigate = useNavigate(), [password, setPassword] = useState(""), [again, setAgain] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const { data, error } = useQuery({ queryKey: ["ticket"], queryFn: () => api<Ticket>("/api/auth/ticket"), retry: false, staleTime: 0, refetchOnWindowFocus: false });
  if (error) return <div className="grid gap-4"><ErrorBox text={errorText(error)} /><Button tone="primary" className="min-h-11" onClick={() => navigate("/boo", { replace: true })}>Start again</Button></div>;
  if (!data) return <Spinner />;
  const ready = data.first_time ? password.length >= data.min_length && password === again : password.length > 0;
  const submit = async () => {
    setBusy(true); setProblem("");
    try { await api("/api/auth/password", { method: "POST", body: { password } }); navigate("/admin", { replace: true }); }
    catch (e) { setProblem(errorText(e)); setPassword(data.first_time ? password : ""); setBusy(false); }
  };
  return <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void submit(); }}>
    <div className="flex items-center gap-3"><Avatar src={data.avatar_url} name={data.username} size={40} /><p className="m-0"><span className="block font-semibold">{data.username}</span><span className="text-mute">{data.first_time ? "Discord confirmed it's you. Now choose a long password." : "Discord confirmed it's you. Now your password."}</span></p></div>
    <input type="text" name="username" autoComplete="username" value={data.username} readOnly hidden />
    <Field label={data.first_time ? "New password" : "Password"} hint={data.first_time ? `${password.length} of ${data.min_length} or more` : undefined}>{(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoFocus autoComplete={data.first_time ? "new-password" : "current-password"} />}</Field>
    {data.first_time && <Field label="Type it again" error={again && again !== password ? "The two don't match." : null}>{(id) => <PasswordInput id={id} value={again} onChange={setAgain} autoComplete="new-password" />}</Field>}
    {data.first_time && <p className="m-0 text-mute">A sentence only you know works best. You need it at every sign-in, so save it somewhere safe.</p>}
    {problem && <ErrorBox text={problem} />}
    <Button type="submit" tone="primary" busy={busy} disabled={!ready} className="min-h-11">{data.first_time ? "Save and sign in" : "Sign in"}</Button>
  </form>;
}

function IdStep({ error }: { error: string | null }) {
  const [id, setId] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState(PROBLEMS[error ?? ""] ?? "");
  const valid = /^\d{15,20}$/.test(id.trim());
  const submit = async () => {
    setBusy(true); setProblem("");
    try { location.assign((await api<{ url: string }>("/api/auth/start", { method: "POST", body: { discord_id: id.trim() } })).url); }
    catch (e) { setProblem(errorText(e)); setBusy(false); }
  };
  return <><p className="mb-6 mt-0 text-mute">Type your Discord user ID, prove on Discord that it's really you, then enter your password.</p>
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void submit(); }}>
      <Field label="Discord user ID" error={id && !/^\d*$/.test(id.trim()) ? "An ID has only digits." : null}>{(field) =>
        <input id={field} className="field num text-[16px]" inputMode="numeric" autoComplete="off" autoFocus value={id} maxLength={22} onChange={(e) => setId(e.target.value)} placeholder="18 or 19 digits" />}</Field>
      {problem && <ErrorBox text={problem} />}
      <Button type="submit" tone="primary" busy={busy} disabled={!valid} className="min-h-11">Continue with Discord</Button>
    </form>
    <details className="mt-6 text-mute"><summary className="cursor-pointer hover:text-bone">Where do I find my ID?</summary>
      <p className="mb-0 mt-2">In Discord, open Settings, then Advanced, and turn on Developer Mode. Right-click your name anywhere and choose Copy User ID.</p></details></>;
}

const Shell = ({ children }: { children: ReactNode }) => {
  const { site } = useSite();
  return <main className="scan grid min-h-dvh place-items-center bg-ink p-5"><div className="relative w-full max-w-md overflow-hidden rounded-lg border border-line-strong bg-panel">
    <h1 className="m-0"><img src={brand(site, "banner", true)} alt="REDGUARD" width={900} height={338} className="block h-auto max-h-44 w-full border-b border-line object-cover" /></h1>
    <div className="px-7 pb-8 pt-6">{children}<Link to="/" className="mt-6 inline-block text-mute hover:text-bone">Back to the front page</Link></div></div></main>;
};
export default function Login() {
  const [params] = useSearchParams();
  return <Shell>{params.get("step") === "password" ? <PasswordStep /> : <IdStep error={params.get("error")} />}</Shell>;
}
