import { ImagePlus, X } from "lucide-react";
import { useRef, useState } from "react";
import { errorText, uploadImage, type Upload } from "../lib/api";

/** Choose or drop an image. It is uploaded and checked right away, with real progress. */
export function ImagePicker({ purpose, value, onChange, label }: { purpose: "message" | "icon" | "wall" | "brand"; value: string | null; onChange: (upload: Upload | null) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null), [share, setShare] = useState<number | null>(null), [over, setOver] = useState(false), [problem, setProblem] = useState("");
  const take = async (file?: File) => {
    if (!file) return;
    setProblem(""); setShare(0);
    try { onChange(await uploadImage(file, purpose, setShare)); } catch (e) { setProblem(errorText(e)); } finally { setShare(null); if (input.current) input.current.value = ""; }
  };
  return <div><div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }} className={`relative flex min-h-16 items-center gap-3 rounded-md border border-dashed p-2 ${over ? "border-hot bg-raised" : "border-line-strong"}`}>
    {value ? <img src={value} alt="" className="h-12 max-w-28 rounded-sm object-contain" /> : <ImagePlus size={20} className="ml-2 text-mute" aria-hidden />}
    <button type="button" onClick={() => input.current?.click()} disabled={share !== null} className="min-h-9 flex-1 text-left text-mute hover:text-bone">{share !== null ? `Uploading ${Math.round(share * 100)}%` : value ? "Choose another image" : label}</button>
    {value && <button type="button" aria-label="Remove the image" onClick={() => onChange(null)} className="grid size-9 place-items-center text-mute hover:text-hot"><X size={16} /></button>}
    {share !== null && <span className="absolute bottom-0 left-0 h-0.5 bg-hot" style={{ width: `${share * 100}%` }} />}
    <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => void take(e.target.files?.[0])} /></div>
    {problem && <p role="alert" className="m-0 mt-1 text-[12px] text-hot">{problem}</p>}</div>;
}
