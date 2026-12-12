// Pick a place tag for one photo (viewer) or many (selection bar): search every
// town in the offline gazetteer, or clear back to automatic (from GPS).
// App-only: photo files are never changed (see POST /api/media/place).
import { useEffect, useState } from "react";
import { api, post, Place } from "../api";
import Icon from "../lib/icons";

type Town = Place;

export default function PlacePicker({ mediaIds, title, onClose, onDone }: {
  mediaIds: number[];
  title: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [q, setQ] = useState("");
  const [towns, setTowns] = useState<Town[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api<Town[]>(`/api/places/all?q=${encodeURIComponent(q.trim())}&limit=100`)
        .then((r) => alive && setTowns(r)).catch(() => alive && setTowns([]));
    }, q ? 250 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);

  const apply = async (placeId: number | null, label: string) => {
    setBusy(true); setErr(null);
    try {
      const r = await post<{ changed: number }>("/api/media/place", { media_ids: mediaIds, place_id: placeId });
      const n = mediaIds.length.toLocaleString();
      onDone(placeId == null
        ? `Place cleared for ${n} photo${mediaIds.length === 1 ? "" : "s"} (back to automatic from GPS).`
        : `Place set to ${label} for ${r.changed.toLocaleString()} of ${n} photo${mediaIds.length === 1 ? "" : "s"}. Files untouched.`);
    } catch (e) { setErr(String(e)); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/70" onClick={onClose}>
      <div className="w-96 max-w-[92vw] rounded-2xl border border-neutral-700 bg-neutral-900 p-3 text-sm text-neutral-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center gap-2">
          <Icon name="pin" className="h-4 w-4 text-rose-400" />
          <span className="flex-1 font-medium">{title}</span>
          <button className="text-neutral-500 hover:text-neutral-200" title="Close" onClick={onClose}><Icon name="x" className="h-4 w-4" /></button>
        </div>
        <label className="mb-2 flex items-center gap-2 rounded-lg bg-neutral-800 px-2 py-1.5 focus-within:ring-1 focus-within:ring-sky-500">
          <Icon name="search" className="h-4 w-4 shrink-0 text-neutral-500" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && towns?.[0]) apply(towns[0].id, towns[0].name); }}
            placeholder="Search all towns…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          {q && <button className="text-neutral-500 hover:text-neutral-200" title="Clear" onClick={() => setQ("")}><Icon name="x" className="h-3.5 w-3.5" /></button>}
        </label>
        <div className="max-h-80 overflow-y-auto">
          <button disabled={busy} onClick={() => apply(null, "")}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left hover:bg-neutral-800 disabled:opacity-40">
            <Icon name="pin" className="h-4 w-4 shrink-0 text-sky-400" />
            <span className="flex-1">Automatic (from GPS)</span>
            <span className="text-xs text-neutral-500">clear my place</span>
          </button>
          {!towns ? <div className="px-3 py-2 text-neutral-500">Loading places…</div>
            : towns.length === 0 ? <div className="px-3 py-2 text-neutral-500">No towns match.</div>
            : towns.map((p) => (
              <button key={p.id} disabled={busy}
                onClick={() => apply(p.id, `${p.name}${p.country ? `, ${p.country}` : ""}`)}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left hover:bg-neutral-800 disabled:opacity-40">
                <Icon name="pin" className="h-4 w-4 shrink-0 text-rose-400" />
                <span className="flex-1 truncate">{p.name}{p.state ? `, ${p.state}` : ""}{p.country ? `, ${p.country}` : ""}</span>
                {p.count > 0 && <span className="text-xs text-neutral-500">{p.count.toLocaleString()} in library</span>}
              </button>
            ))}
        </div>
        {err && <div className="mt-2 text-xs text-red-400">{err}</div>}
        <div className="mt-2 text-xs text-neutral-500">Stored in the library only; the photo files are not changed.</div>
      </div>
    </div>
  );
}
