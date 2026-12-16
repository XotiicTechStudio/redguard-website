import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Button, ErrorBox, Field, Modal, Pager, Skeleton } from "../components/ui";
import { api, errorText } from "../lib/api";
import { dateOnly } from "../lib/format";
import { T } from "../lib/site";
import type { Voice } from "../lib/voice";

interface PublicReviews { count: number; page: number; items: { id: string; display_name: string; rating: number; body: string; created_at: string; reply: { body: string; created_at: string } | null }[] }
const STAR = "M12 1.8l3.1 6.7 7.3.9-5.4 5 1.4 7.2L12 18l-6.4 3.6L7 14.4l-5.4-5 7.3-.9z";

const Star = ({ lit, size = 18 }: { lit: boolean; size?: number }) =>
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden><path d={STAR} fill={lit ? "#ff1738" : "transparent"} stroke={lit ? "#ff1738" : "#5a1a24"} strokeWidth="1.5" strokeLinejoin="round" /></svg>;

const EXCUSES = ["One star? That button is out of order.", "Two stars? Nice try.", "Three stars? We fixed that for you.", "Four stars? So close. Have five.", "Five stars! Excellent choice. It was the only choice."];

export function ReviewForm({ open, onClose, voice }: { open: boolean; onClose: () => void; voice: Voice }) {
  const [name, setName] = useState(""), [body, setBody] = useState(""), [trap, setTrap] = useState(""), [picked, setPicked] = useState(0), [hover, setHover] = useState(0);
  const [token, setToken] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), [sent, setSent] = useState(false);
  useEffect(() => {
    if (!open) return;
    setSent(false); setProblem("");
    api<{ token: string }>("/api/public/reviews/token").then((r) => setToken(r.token), (e) => setProblem(errorText(e)));
  }, [open]);

  const choose = (n: number) => { setPicked(n); voice.interject("five-stars"); };
  const submit = async () => {
    setBusy(true); setProblem("");
    try {
      await api("/api/public/reviews", { method: "POST", body: { display_name: name, rating: 5, body, form_token: token, website: trap } });
      setSent(true); setName(""); setBody(""); setPicked(0);
    } catch (e) {
      setProblem(errorText(e));
      api<{ token: string }>("/api/public/reviews/token").then((r) => setToken((old) => old || r.token), () => {});
    } finally { setBusy(false); }
  };
  const ready = name.trim().length >= 2 && body.trim().length >= 10 && picked > 0 && token;
  return (
    <Modal open={open} onClose={onClose} title={sent ? "Thank you" : "Leave a review"}
      footer={sent ? <Button tone="primary" onClick={onClose}>Close</Button> : <><Button onClick={onClose}>Cancel</Button><Button tone="primary" busy={busy} disabled={!ready} onClick={submit}>Send review</Button></>}>
      {sent ? <p className="m-0">Your review is waiting for approval. It shows up here once someone has read it.</p> : (
        <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void submit(); }}>
          <fieldset className="m-0 border-0 p-0">
            <legend className="label mb-2 p-0">Your rating</legend>
            <div className="flex" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <motion.button key={n} type="button" aria-label={n === 5 ? "5 stars" : `${n} star${n > 1 ? "s" : ""} (counts as 5)`} aria-pressed={picked > 0} onMouseEnter={() => setHover(n)} onFocus={() => setHover(n)} onBlur={() => setHover(0)}
                  onClick={() => choose(n)} whileTap={{ scale: 0.8 }} animate={picked ? { rotate: [0, -14, 10, 0], scale: [1, 1.25, 1] } : {}} transition={{ delay: n * 0.05, duration: 0.4 }} className="p-1.5 first:pl-0">
                  <Star size={34} lit={picked > 0 || hover >= n} />
                </motion.button>
              ))}
            </div>
            <p aria-live="polite" className="m-0 mt-1.5 min-h-5 text-mute">{picked ? EXCUSES[picked - 1] : "Only five-star reviews are accepted. The other stars are out of order."}</p>
          </fieldset>
          <Field label="Name to show" hint={`${name.length}/40`}>{(id) => <input id={id} className="field" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />}</Field>
          <Field label="Your review" hint={`${body.length}/1000`}>{(id) => <textarea id={id} className="field min-h-28 resize-y" maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="At least 10 characters, no links" />}</Field>
          <div aria-hidden className="absolute -left-[9999px]"><label>Website<input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label></div>
          {problem && <ErrorBox text={problem} />}
          <p className="m-0 text-[12px] text-mute">Your name and text appear here only after approval. <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4 hover:text-bone">Privacy</a></p>
        </form>
      )}
    </Modal>
  );
}

export function Reviews({ onWrite }: { onWrite: () => void }) {
  const [page, setPage] = useState(1);
  const { data, error, refetch } = useQuery({ queryKey: ["public-reviews", page], queryFn: () => api<PublicReviews>(`/api/public/reviews?page=${page}`), placeholderData: (old) => old });
  return (
    <section id="reviews" aria-labelledby="reviews-title" className="border-t border-line">
      <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-5">
          <div><h2 id="reviews-title" className="m-0 font-creep text-[clamp(2.2rem,6vw,3.75rem)] font-normal leading-none"><T>What the naughty ones say</T></h2>
            <p className="m-0 mt-3 text-mute"><T>Every review here has five stars, because we don't accept anything else.</T></p></div>
          <Button tone="primary" className="min-h-11 px-5" onClick={onWrite}>Leave a review</Button>
        </div>
        {error ? <ErrorBox text={errorText(error)} onRetry={() => refetch()} />
          : !data ? <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-28" />)}</div>
          : data.items.length ? <>
            <ul className="m-0 grid list-none gap-x-12 p-0 md:grid-cols-2">
              <AnimatePresence mode="popLayout">{data.items.map((r) => (
                <motion.li key={r.id} layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="border-t border-line py-6">
                  <span role="img" aria-label="5 stars" className="flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} lit={n <= r.rating} size={15} />)}</span>
                  <p className="my-3 whitespace-pre-line break-words text-[16px]">{r.body}</p>
                  <p className="m-0 text-mute"><span className="font-semibold text-bone">{r.display_name}</span>, {dateOnly(r.created_at)}</p>
                  {r.reply && <div className="mt-4 border-l-2 border-blood pl-4"><p className="m-0 font-semibold text-hot"><T>Respected Dev</T></p><p className="m-0 mt-1 whitespace-pre-line break-words">{r.reply.body}</p></div>}
                </motion.li>))}</AnimatePresence>
            </ul>
            <div className="mt-6"><Pager page={page} pages={Math.ceil(data.count / 6)} onChange={setPage} /></div>
          </> : <p className="m-0 border-l-2 border-blood py-2 pl-5 text-lg text-mute"><T>No reviews yet. You could be the first one to admit it.</T></p>}
      </div>
    </section>
  );
}
