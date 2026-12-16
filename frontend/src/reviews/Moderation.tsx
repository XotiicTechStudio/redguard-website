import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Empty, ErrorBox, Modal, Pager, Panel, Skeleton, Tabs, useToast } from "../components/ui";
import { api, errorText } from "../lib/api";
import { ago } from "../lib/format";
import { T, Title } from "../lib/site";
import type { Review } from "../lib/types";

type Status = Review["status"];
export function Moderation() {
  const [status, setStatus] = useState<Status>("pending"), [page, setPage] = useState(1), [answer, setAnswer] = useState<{ review: Review; text: string } | null>(null), [gone, setGone] = useState<Review | null>(null), client = useQueryClient(), toast = useToast();
  const { data, error, refetch } = useQuery({ queryKey: ["reviews", status, page], queryFn: () => api<{ items: Review[]; counts: Record<Status, number> }>(`/api/reviews?status=${status}&page=${page}`) });
  const change = useMutation({ mutationFn: (v: { path: string; method: string; body?: unknown; done: string }) => api(v.path, { method: v.method, body: v.body }), onError: (e) => toast(errorText(e), "bad"), onSuccess: (_, v) => { toast(v.done, "good"); setAnswer(null); setGone(null); void client.invalidateQueries({ queryKey: ["reviews"] }); } });
  const set = (r: Review, to: Status, done: string) => change.mutate({ path: `/api/reviews/${r.id}`, method: "PUT", body: { status: to }, done });
  const names: Record<Status, string> = { pending: "Waiting", approved: "Public", rejected: "Rejected" };
  return <div className="grid gap-5"><Title>Reviews</Title><Tabs label="Reviews" value={status} onChange={(s) => { setStatus(s); setPage(1); }} tabs={(Object.keys(names) as Status[]).map((k) => ({ key: k, label: <><T>{names[k]}</T> <span className="num text-mute">{data?.counts[k] ?? ""}</span></> }))} />
    {error ? <ErrorBox text={errorText(error)} onRetry={() => refetch()} /> : !data ? <Skeleton className="h-48" /> : <Panel flush>{!data.items.length ? <Empty title="No reviews here" /> : <ul className="m-0 list-none divide-y divide-line p-0">{data.items.map((r) => <li key={r.id} className="grid gap-3 p-4 lg:grid-cols-[1fr_auto]"><div className="min-w-0"><p className="m-0"><strong>{r.display_name}</strong> <span className="text-mute">{ago(r.created_at)}</span></p><p className="m-0 mt-1 whitespace-pre-line break-words">{r.body}</p>
      {r.reply && <div className="mt-3 border-l-2 border-blood pl-3"><span className="font-semibold text-hot"><T>Respected Dev</T></span><p className="m-0 whitespace-pre-line break-words">{r.reply.body}</p></div>}</div>
      <div className="flex flex-wrap items-start gap-2">{status !== "approved" && <Button tone="primary" disabled={change.isPending} onClick={() => set(r, "approved", "Approved. It's public now.")}>Approve</Button>}{status !== "rejected" && <Button disabled={change.isPending} onClick={() => set(r, "rejected", "Rejected.")}>Reject</Button>}<Button onClick={() => setAnswer({ review: r, text: r.reply?.body ?? "" })}>{r.reply ? "Edit reply" : "Reply"}</Button><Button tone="danger" onClick={() => setGone(r)}>Delete</Button></div></li>)}</ul>}</Panel>}
    {data && <Pager page={page} pages={Math.ceil(data.counts[status] / 25)} onChange={setPage} />}
    <Modal open={!!answer} title="Reply to a review" onClose={() => setAnswer(null)} footer={<>{answer?.review.reply && <Button tone="danger" onClick={() => change.mutate({ path: `/api/reviews/${answer.review.id}/reply`, method: "PUT", body: { reply: null }, done: "Reply removed." })}>Remove reply</Button>}<Button onClick={() => setAnswer(null)}>Cancel</Button><Button tone="primary" busy={change.isPending} disabled={!answer?.text.trim()} onClick={() => answer && change.mutate({ path: `/api/reviews/${answer.review.id}/reply`, method: "PUT", body: { reply: answer.text }, done: "Reply saved." })}>Save reply</Button></>}>
      {answer && <div className="grid gap-3"><p className="m-0 border-l-2 border-line-strong pl-3 text-mute">{answer.review.body}</p><textarea autoFocus aria-label="Your reply" maxLength={1000} className="field min-h-28" value={answer.text} onChange={(e) => setAnswer({ ...answer, text: e.target.value })} /><p className="m-0 text-mute">Visitors only see "Respected Dev", never who wrote it.</p></div>}</Modal>
    <Modal open={!!gone} title="Delete this review" onClose={() => setGone(null)} footer={<><Button onClick={() => setGone(null)}>Cancel</Button><Button tone="danger" busy={change.isPending} onClick={() => gone && change.mutate({ path: `/api/reviews/${gone.id}`, method: "DELETE", done: "Review deleted." })}>Delete for good</Button></>}>The review by {gone?.display_name} is gone for good. Reject it instead if you may want it back.</Modal>
  </div>;
}
