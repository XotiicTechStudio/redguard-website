import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ImagePicker } from "../components/ImagePicker";
import { Button, Field, Modal, Panel, useToast } from "../components/ui";
import { api, errorText } from "../lib/api";
import { COLORS, T, Title, applyColors, brand, useSite, type Site } from "../lib/site";

/** The owner's page for names, colours and pictures. Every change shows right away; nobody else sees colours until they are saved. */
export function Look() {
  const { site, save, editing, setEditing } = useSite(), toast = useToast(), client = useQueryClient();
  const [colors, setColors] = useState(site.colors), [reset, setReset] = useState(false), [busy, setBusy] = useState(false);
  const [lines, setLines] = useState("");
  useEffect(() => setColors(site.colors), [site.colors]);
  useEffect(() => setLines(Object.entries(site.texts).filter(([k]) => k.startsWith("jester.")).map(([, v]) => v).join("\n")), [site.texts]);
  useEffect(() => { applyColors(colors); return () => applyColors(site.colors); }, [colors, site.colors]);
  const act = async (work: () => Promise<unknown>, done: string) => { setBusy(true); try { await work(); toast(done, "good"); } catch (e) { toast(errorText(e), "bad"); } finally { setBusy(false); } };
  const dirty = JSON.stringify(colors) !== JSON.stringify(site.colors);
  const saveLines = () => {
    const wanted = lines.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 20).map((l) => l.slice(0, 200));
    const texts: Record<string, string | null> = {};
    for (let i = 1; i <= 20; i++) if (wanted[i - 1] || site.texts[`jester.${i}`]) texts[`jester.${i}`] = wanted[i - 1] ?? null;
    return act(() => save({ texts }), "Saved. He knows your lines now.");
  };
  return <div className="grid gap-5"><Title>Look and names</Title>
    <Panel title="Names and texts"><p className="mb-4 mt-0 max-w-2xl"><T>Turn on editing, then click any outlined text to change it. It works on every page, and you can always go back to the original.</T></p>
      <div className="flex flex-wrap gap-2"><Button tone="primary" onClick={() => setEditing(!editing)}>{editing ? "Stop editing" : "Edit the dashboard"}</Button><Link to="/?edit" className="inline-flex min-h-9 items-center rounded-md border border-line-strong px-3 font-semibold hover:border-hot"><T>Edit the front page</T></Link></div></Panel>
    <Panel title="Colours" action={<div className="flex gap-2">{dirty && <Button onClick={() => setColors(site.colors)}>Undo</Button>}<Button tone="primary" busy={busy} disabled={!dirty} onClick={() => act(() => save({ colors: Object.fromEntries(Object.keys(COLORS).map((k) => [k, colors[k] ?? null])) }), "Colours saved for everyone.")}>Save colours</Button></div>}>
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{Object.entries(COLORS).map(([key, [name, original]]) => <div key={key} className="flex items-center gap-3"><input type="color" aria-label={name} className="h-9 w-14 shrink-0 bg-transparent" value={colors[key] ?? original} onChange={(e) => setColors({ ...colors, [key]: e.target.value })} /><span className="flex-1">{name}</span>
        {colors[key] && colors[key] !== original && <button type="button" onClick={() => { const { [key]: _, ...rest } = colors; setColors(rest); }} className="min-h-8 text-mute underline underline-offset-4 hover:text-bone">Original</button>}</div>)}</div></Panel>
    <Panel title="Pictures"><div className="grid gap-5 md:grid-cols-2">{(["logo", "banner"] as const).map((k) => <Field key={k} label={k === "logo" ? "Logo" : "Banner"}>{() => <ImagePicker purpose="brand" label="Choose an image" value={brand(site, k, true)} onChange={(u) => void act(() => save({ images: { [k]: u?.id ?? null } }), u ? "New picture saved." : "The original picture is back.")} />}</Field>)}</div></Panel>
    <Panel title="Lines for the jester" action={<Button tone="primary" busy={busy} onClick={saveLines}>Save lines</Button>}><Field label="One line each, up to 20" hint="Read out by the visitor's own device">{(id) => <textarea id={id} className="field min-h-32" value={lines} onChange={(e) => setLines(e.target.value)} placeholder="You forgot to feed your goldfish. Again." />}</Field></Panel>
    <div><Button tone="danger" onClick={() => setReset(true)}>Put everything back to the original</Button></div>
    <Modal open={reset} title="Back to the original look" onClose={() => setReset(false)} footer={<><Button onClick={() => setReset(false)}>Cancel</Button><Button tone="danger" busy={busy} onClick={() => act(async () => { client.setQueryData(["site"], await api<Site>("/api/owner/site", { method: "DELETE" })); setReset(false); }, "Everything is back to the original.")}>Reset everything</Button></>}>All your names, colours, pictures and jester lines are removed. This can't be undone.</Modal>
  </div>;
}
