import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, ErrorBox, Field } from "../components/ui";
import { api, errorText } from "../lib/api";

const PROBLEMS: Record<string, string> = {
  expired: "That sign-in took too long or was already used. Please try again.",
  cancelled: "You cancelled the sign-in on Discord.",
  discord: "Discord didn't answer properly. Please try again in a moment.",
  mismatch: "You signed in to Discord with a different account than the ID you typed.",
  denied: "This Discord account has no access.",
  needs_2fa: "Turn on two-factor authentication in Discord first, then try again.",
};

export default function Login() {
  const [params] = useSearchParams();
  const [id, setId] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState(PROBLEMS[params.get("error") ?? ""] ?? "");
  const valid = /^\d{15,20}$/.test(id.trim());
  const submit = async () => {
    setBusy(true); setProblem("");
    try { location.assign((await api<{ url: string }>("/api/auth/start", { method: "POST", body: { discord_id: id.trim() } })).url); }
    catch (e) { setProblem(errorText(e)); setBusy(false); }
  };
  return (
    <main className="scan grid min-h-dvh place-items-center bg-ink p-5">
      <div className="relative w-full max-w-md overflow-hidden rounded-lg border border-line-strong bg-panel">
        <h1 className="m-0"><img src="/assets/brand/banner-900.webp" alt="REDGUARD" width={900} height={338} className="block h-auto w-full border-b border-line" /></h1>
        <div className="px-7 pb-8 pt-6">
        <p className="mb-6 mt-0 text-mute">Type your Discord user ID, then prove on Discord that it's really you.</p>
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (valid && !busy) void submit(); }}>
          <Field label="Discord user ID" error={id && !/^\d*$/.test(id.trim()) ? "An ID has only digits." : null}>{(field) =>
            <input id={field} className="field num text-[16px]" inputMode="numeric" autoComplete="off" autoFocus value={id} maxLength={22} onChange={(e) => setId(e.target.value)} placeholder="18 or 19 digits" />}</Field>
          {problem && <ErrorBox text={problem} />}
          <Button type="submit" tone="primary" busy={busy} disabled={!valid} className="min-h-11">Continue with Discord</Button>
        </form>
        <details className="mt-6 text-mute"><summary className="cursor-pointer hover:text-bone">Where do I find my ID?</summary>
          <p className="mb-0 mt-2">In Discord, open Settings, then Advanced, and turn on Developer Mode. Right-click your name anywhere and choose Copy User ID.</p></details>
        <Link to="/" className="mt-6 inline-block text-mute hover:text-bone">Back to the front page</Link>
        </div>
      </div>
    </main>
  );
}
