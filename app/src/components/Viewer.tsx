// Full-screen photo/video viewer. Arrow keys move, Esc closes, I toggles info,
// F toggles face boxes, P the colour picker, S presents on another screen,
// , and . step through the frames of an animated picture. Clicking a face box
// lets you name or correct it. Zoom: mouse wheel or pinch (around the pointer),
// double-click, + / - / 0 keys; drag to move around a zoomed photo. L starts a slideshow,
// H adds to (or removes from) favourites.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, bigPreviewUrl, chipUrl, markMedia, EditInfo, Face, fileUrl, FramesInfo, frameUrl, Media, MediaDetail, Person, post, previewUrl, thumbUrl } from "../api";
import EditDialog from "./EditDialog";
import Slideshow from "./Slideshow";
import PrintDialog from "./PrintDialog";
import { ColorPicker, DetailsBlock, FramesBar, useDetails } from "./ViewerTools";
import { closePresenter, listen, openPresenter, send } from "../lib/present";
import { fmtBytes, fmtTaken } from "../lib/format";
import Icon from "../lib/icons";
import PlacePicker from "./PlacePicker";
import { openPerson } from "../lib/nav";

export default function Viewer({ index, total, getItem, onIndex, onClose, onChanged, slideshow = false }: {
  index: number;
  total: number;
  getItem: (i: number) => Media | undefined;
  onIndex: (i: number) => void;
  onClose: () => void;
  onChanged?: () => void;          // an edit added or rewrote a photo
  slideshow?: boolean;             // start playing straight away
}) {
  const item = getItem(index);
  const [detail, setDetail] = useState<MediaDetail | null>(null);
  const [showInfo, setShowInfo] = useState(true);
  const [showFaces, setShowFaces] = useState(true);
  const [editing, setEditing] = useState<Face | null>(null);
  const [reload, setReload] = useState(0);
  const [edit, setEdit] = useState(false);
  const [edits, setEdits] = useState<EditInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bust, setBust] = useState(0);     // reload the picture after "Replace original"
  const [picking, setPicking] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [frames, setFrames] = useState<FramesInfo | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const details = useDetails(item?.kind === "video" ? undefined : item?.id, showInfo);
  const zoom = useZoom(item?.id);
  const [show, setShow] = useState(slideshow);
  // The photograph is fitted to the space between the top bar and the filmstrip,
  // which changes when the info drawer opens or the window is resized.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageH, setStageH] = useState(0);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageH(el.clientHeight));
    ro.observe(el);
    setStageH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName) || edit || show) return;
      if (e.key.toLowerCase() === "l") { zoom.reset(); setShow(true); return; }
      if (e.key.toLowerCase() === "h") { toggleFav(); return; }
      if (e.key === "+" || e.key === "=") { zoom.step(1.5); return; }
      if (e.key === "-" || e.key === "_") { zoom.step(1 / 1.5); return; }
      if (e.key === "0") { zoom.reset(); return; }
      if (e.key === "Escape" && zoom.z > 1) { zoom.reset(); return; }
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && index + 1 < total) onIndex(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      else if (e.key.toLowerCase() === "i") setShowInfo((v) => !v);
      else if (e.key.toLowerCase() === "f") setShowFaces((v) => !v);
      else if (e.key.toLowerCase() === "p") setPicking((v) => !v);
      else if (e.key.toLowerCase() === "s") togglePresent();
      else if ((e.key === "," || e.key === ".") && frames && frames.count > 1) {
        setPlaying(false);
        setFrame((f) => Math.max(0, Math.min(frames.count - 1, f + (e.key === "," ? -1 : 1))));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, total, onIndex, onClose, edit, frames, presenting, zoom.z, show]);

  useEffect(() => {
    setDetail(null); setEditing(null);
    if (!item) return;
    let alive = true;
    api<MediaDetail>(`/api/media/${item.id}`).then((d) => alive && setDetail(d)).catch(() => {});
    setEdits(null);
    setFrames(null); setFrame(0); setPlaying(true);
    if (item.kind !== "video" && /\.(gif|webp|png|apng|tiff?)$/i.test(item.filename))
      api<FramesInfo>(`/api/media/${item.id}/frames`).then((f) => alive && f.count > 1 && setFrames(f)).catch(() => {});
    if (item.kind !== "video") api<EditInfo>(`/api/edit/${item.id}/info`).then((d) => alive && setEdits(d)).catch(() => {});
    getItem(index + 1); getItem(index - 1); // warm neighbouring months
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, reload]);

  const [favOverride, setFavOverride] = useState<Record<number, boolean>>({});
  const fav = item ? (favOverride[item.id] ?? !!(detail?.favorite ?? item.favorite)) : false;
  const toggleFav = async () => {
    if (!item) return;
    const v = !fav;
    setFavOverride((o) => ({ ...o, [item.id]: v }));
    item.favorite = v ? 1 : 0;
    try { await markMedia([item.id], { favorite: v }); } catch (e) { setNotice(String(e)); }
  };
  const archive = async () => {
    if (!item) return;
    const v = !(detail?.archived);
    try {
      await markMedia([item.id], { archived: v });
      setNotice(v ? "Moved to Archive (Library › Archive). It stays on disk." : "Back in the library.");
      setReload((r) => r + 1); onChanged?.();
    } catch (e) { setNotice(String(e)); }
  };

  const togglePresent = async () => {
    if (presenting) { await closePresenter(); setPresenting(false); return; }
    try { setNotice(await openPresenter()); setPresenting(true); } catch (e) { setNotice(`Could not present: ${e}`); }
  };
  const animated = frames && frames.count > 1;
  const shownSrc = !item ? "" : item.kind === "video" ? fileUrl(item.id)
    : animated ? (playing && !/\.tiff?$/i.test(item.filename) ? fileUrl(item.id) : frameUrl(item.id, frame))
    : previewUrl(item.id, bust || undefined);
  // Zoomed in on a still photo: swap in a sharper picture once it has loaded.
  const [sharp, setSharp] = useState<string | null>(null);
  useEffect(() => { setSharp(null); }, [item?.id, bust]);
  useEffect(() => {
    if (!item || item.kind === "video" || animated || zoom.z < 1.4 || sharp) return;
    const url = bigPreviewUrl(item.id, 4096, bust || undefined);
    const im = new Image();
    im.onload = () => setSharp(url);
    im.src = url;
    return () => { im.onload = null; };
  }, [item?.id, animated, zoom.z >= 1.4, sharp, bust]);
  useEffect(() => {
    if (!presenting || !item) return;
    const msg = { type: "show" as const, src: item.kind === "video" ? fileUrl(item.id) : animated ? fileUrl(item.id) : previewUrl(item.id, bust || undefined),
      kind: item.kind === "video" ? "video" as const : "image" as const };
    send(msg);
    const stop = listen((m) => {
      if (m.type === "hello") send(msg);
      if (m.type === "bye") setPresenting(false);
    });
    return stop;
  }, [presenting, item?.id, bust, animated]);
  useEffect(() => () => { if (presenting) closePresenter(); }, [presenting]);
  // TIFF pages (and paused animations) are shown frame by frame; playing a TIFF steps on a timer.
  useEffect(() => {
    if (!animated || !playing || !item || !/\.tiff?$/i.test(item.filename)) return;
    const t = setTimeout(() => setFrame((f) => (f + 1) % frames!.count), Math.max(300, frames!.durations[frame] || 800));
    return () => clearTimeout(t);
  }, [animated, playing, frame, frames, item]);

  // Load the next and previous pictures ahead, so moving between photos is instant.
  const preloaded = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    const t = setTimeout(() => {
      preloaded.current = [1, -1, 2].flatMap((d) => {
        const m = getItem(index + d);
        if (!m || m.kind === "video") return [];
        const im = new Image();
        im.decoding = "async";
        im.src = previewUrl(m.id);
        return [im];
      });
    }, 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, item?.id]);

  const count = (index + 1).toLocaleString();
  return (
    <div data-theme="dark" className="pe-lightbox fixed inset-0 z-50 flex flex-col">
      {/* Top action bar: back, file name and index, then actions. */}
      <div className="pe-lightbox-bar relative z-30 flex shrink-0 items-center gap-2 overflow-x-auto px-3 py-2.5 text-sm">
        <button className="pe-iconbtn shrink-0" onClick={onClose} title="Back (Esc)">
          <Icon name="back" className="h-4 w-4" /><span className="hidden sm:inline">Back</span></button>
        <div className="min-w-0 max-w-[22rem] px-1">
          <div className="truncate text-sm font-medium text-white" title={item?.filename}>{item?.filename ?? "Loading…"}</div>
          <div className="truncate text-[11px] text-neutral-400">{count} of {total.toLocaleString()}{item?.taken ? ` · ${fmtTaken(item.taken)}` : ""}</div>
        </div>
        <span className="flex-1" />
        <div className="flex shrink-0 items-center gap-0.5">
          <button className="pe-iconbtn" data-active={showInfo ? "true" : undefined} title="Info (I)" onClick={() => setShowInfo((v) => !v)}>
            <Icon name="info" className="h-4 w-4" /><span className="hidden xl:inline">Info</span></button>
          <button className="pe-iconbtn" data-active={showFaces ? "true" : undefined} title="Faces (F)" onClick={() => setShowFaces((v) => !v)}>
            <Icon name="people" className="h-4 w-4" /><span className="hidden xl:inline">Faces</span></button>
          <button className="pe-iconbtn" data-active={fav ? "true" : undefined} title="Favourite (H)" onClick={toggleFav}>
            <Icon name="heart" filled={fav} className="h-4 w-4" /><span className="hidden xl:inline">Favourite</span></button>
          {item && <button className="pe-iconbtn" title={detail?.archived ? "Bring back into the library" : "Hide from the library without deleting"} onClick={archive}>
            <Icon name={detail?.archived ? "unarchive" : "archive"} className="h-4 w-4" /><span className="hidden xl:inline">{detail?.archived ? "Unarchive" : "Archive"}</span></button>}
          {item && item.kind !== "video" && (
            <button className="pe-iconbtn" title="Edit" onClick={() => setEdit(true)}>
              <Icon name="edit" className="h-4 w-4" /><span className="hidden xl:inline">Edit</span></button>
          )}
          <button className="pe-iconbtn" title="Slideshow (L)" onClick={() => { zoom.reset(); setShow(true); }}>
            <Icon name="play" className="h-4 w-4" /><span className="hidden xl:inline">Slideshow</span></button>
          {item && item.kind !== "video" && (
            <button className="pe-iconbtn" data-active={picking ? "true" : undefined} title="Read the colour of any point (P)" onClick={() => setPicking((v) => !v)}>
              <Icon name="sparkles" className="h-4 w-4" /><span className="hidden xl:inline">Colour</span></button>
          )}
          {item && item.kind !== "video" && (
            <button className="pe-iconbtn" title="Print…" onClick={() => setPrinting(true)}>
              <Icon name="printer" className="h-4 w-4" /><span className="hidden xl:inline">Print</span></button>
          )}
          <button className="pe-iconbtn" data-active={presenting ? "true" : undefined}
            title="Show the photos full screen on another display (TV, projector)" onClick={togglePresent}>
            <Icon name="film" className="h-4 w-4" /><span className="hidden xl:inline">{presenting ? "Stop presenting" : "Present"}</span></button>
          {item && item.kind !== "video" && (
            <span className="ml-1 flex shrink-0 items-center overflow-hidden rounded-full border border-white/15 bg-white/5">
              <button className="px-2.5 py-1 text-sm hover:bg-white/10" title="Zoom out (-)" onClick={() => zoom.step(1 / 1.5)}>−</button>
              <button className="min-w-[3.25rem] px-1 py-1 text-xs tabular-nums hover:bg-white/10" title="Fit to screen (0)" onClick={zoom.reset}>
                {zoom.z > 1 ? `${Math.round(zoom.z * 100)}%` : "Fit"}</button>
              <button className="px-2.5 py-1 hover:bg-white/10" title="Zoom in (+)" onClick={() => zoom.step(1.5)}>+</button>
            </span>
          )}
        </div>
      </div>

      {/* Stage: the photo, arrows, and the info drawer. */}
      <div className="relative flex min-h-0 flex-1">
        <div ref={stageRef} className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden" onClick={(e) => e.target === e.currentTarget && onClose()}>
          {!item ? (
            <span className="text-neutral-500">Loading…</span>
          ) : item.kind === "video" ? (
            <video key={item.id} src={fileUrl(item.id)} controls autoPlay className="max-h-full max-w-full" />
          ) : (
            <div className="relative inline-block will-change-transform" {...zoom.bind}
              style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.z})`, transition: zoom.dragging ? "none" : "transform 120ms ease-out",
                cursor: picking ? undefined : zoom.z > 1 ? (zoom.dragging ? "grabbing" : "grab") : "zoom-in" }}>
              <img key={`${item.id}-${bust}`} ref={(el) => { imgRef.current = el; if (el !== imgEl) setImgEl(el); }} src={sharp ?? shownSrc}
                style={stageH ? { maxHeight: Math.max(120, stageH - 24) } : undefined}
                className={`block max-h-full max-w-full object-contain ${animated && item.width ? "min-h-[40vh]" : ""}`} draggable={false}
                decoding="async" />
              {showFaces && detail?.faces.map((f) => (
                <button key={f.id} onClick={() => !zoom.moved() && setEditing(f)}
                  className={`absolute border-2 ${f.person ? "border-sky-400" : "border-white/60"} hover:border-amber-400`}
                  style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}>
                  <span className="absolute left-0 top-full mt-0.5 whitespace-nowrap rounded bg-black/70 px-1 text-xs">
                    {f.person ?? "?"}{f.assigned_by === "auto" ? " (suggested)" : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
          <button className="pe-navarrow absolute left-3 top-1/2 -translate-y-1/2" disabled={index === 0}
            onClick={() => onIndex(index - 1)} title="Previous (←)"><Icon name="chevronLeft" className="h-6 w-6" /></button>
          <button className="pe-navarrow absolute right-3 top-1/2 -translate-y-1/2" disabled={index + 1 >= total}
            onClick={() => onIndex(index + 1)} title="Next (→)"><Icon name="chevronRight" className="h-6 w-6" /></button>
          {picking && item && item.kind !== "video" && (
            <ColorPicker img={imgEl} src={animated ? frameUrl(item.id, frame) : previewUrl(item.id, bust || undefined)} onClose={() => setPicking(false)} />
          )}
          {!picking && animated && item && (
            <FramesBar id={item.id} info={frames!} frame={frame} playing={playing} onFrame={setFrame} onPlaying={setPlaying} onNotice={setNotice} />
          )}
          {editing && (
            <FaceEditor face={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); setReload((r) => r + 1); }} />
          )}
        </div>
        {detail && <InfoPanel open={showInfo} d={detail} edits={edits} onClose={() => setShowInfo(false)}
          onPlaceChanged={() => { setReload((r) => r + 1); onChanged?.(); }}
          onFace={(f) => (f.person_id != null ? (onClose(), openPerson(f.person_id)) : setEditing(f))}><DetailsBlock d={details} /></InfoPanel>}
      </div>

      {notice && (
        <div className="absolute bottom-28 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-neutral-900/95 px-4 py-2 text-xs text-emerald-300 shadow-xl ring-1 ring-neutral-700 backdrop-blur">
          <span>{notice}</span><button onClick={() => setNotice(null)} title="Close"><Icon name="x" className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* Bottom filmstrip. */}
      {!show && <Filmstrip index={index} total={total} getItem={getItem} onIndex={onIndex} />}

      {show && <Slideshow index={index} total={total} getItem={getItem} onIndex={onIndex} onStop={() => (slideshow ? onClose() : setShow(false))} />}
      {printing && item && <PrintDialog mediaIds={[item.id]} onClose={() => setPrinting(false)} />}
      {edit && item && <EditDialog mediaIds={[item.id]} onClose={() => setEdit(false)}
        onSaved={(msg) => { setNotice(msg); setReload((r) => r + 1); setBust(Date.now()); onChanged?.(); }} />}
    </div>
  );
}

// A row of nearby thumbnails; the current photo is highlighted and scrolled into view.
function Filmstrip({ index, total, getItem, onIndex }: {
  index: number; total: number; getItem: (i: number) => Media | undefined; onIndex: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[data-current="true"]');
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [index]);
  const from = Math.max(0, index - 14);
  const to = Math.min(total - 1, index + 14);
  return (
    <div className="pe-filmstrip relative z-10 flex shrink-0 items-center gap-2 px-3 pb-3 pt-2">
      <div ref={ref} className="flex min-w-0 flex-1 items-center justify-center gap-2 overflow-x-auto py-1">
        {Array.from({ length: to - from + 1 }, (_, k) => {
          const i = from + k;
          const m = getItem(i);
          return (
            <button key={i} onClick={() => onIndex(i)} title={m?.filename ?? `Photo ${i + 1}`}
              data-current={i === index ? "true" : undefined}
              className={`pe-film-thumb shrink-0 ${i === index ? "h-16 w-24" : "h-12 w-[4.5rem]"}`}>
              {m?.has_thumb ? (
                <img src={thumbUrl(m.id, m.size)} alt="" loading="lazy" decoding="async" draggable={false}
                  className="h-full w-full object-cover" />
              ) : (
                <span className="grid h-full w-full place-items-center bg-neutral-900 text-[10px] text-neutral-500">
                  {m ? m.kind === "video" ? "▶" : "…" : ""}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Zoom and pan for the picture. The wrapper is centred, so offsets are measured from its centre.
const MAX_Z = 8;
function useZoom(resetKey: unknown) {
  const [st, setSt] = useState({ z: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null);
  const movedRef = useRef(false);
  useEffect(() => { setSt({ z: 1, x: 0, y: 0 }); }, [resetKey]);

  // zoom by factor f (or to an exact level) keeping the point p (offset from the picture's resting centre) still
  const zoomAt = (f: number, px: number, py: number, exact = false) => setSt((s) => {
    const nz = Math.min(MAX_Z, Math.max(1, exact ? f : s.z * f));
    if (nz === 1) return { z: 1, x: 0, y: 0 };
    const k = nz / s.z;
    return { z: nz, x: px - (px - s.x) * k, y: py - (py - s.y) * k };
  });
  const centreOf = (el: HTMLElement, s: { x: number; y: number }) => {
    const r = el.getBoundingClientRect();
    return { cx: r.left + r.width / 2 - s.x, cy: r.top + r.height / 2 - s.y };
  };

  const bind = {
    onWheel: (e: React.WheelEvent<HTMLDivElement>) => {
      const { cx, cy } = centreOf(e.currentTarget, st);
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025));   // pinch sends ctrl + small deltas
      zoomAt(f, e.clientX - cx, e.clientY - cy);
    },
    onDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => {
      const { cx, cy } = centreOf(e.currentTarget, st);
      if (st.z > 1) setSt({ z: 1, x: 0, y: 0 }); else zoomAt(2.5, e.clientX - cx, e.clientY - cy, true);
    },
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      movedRef.current = false;
      if (st.z <= 1 || e.button !== 0) return;
      drag.current = { sx: e.clientX, sy: e.clientY, x: st.x, y: st.y, moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      if (!d.moved) { d.moved = true; movedRef.current = true; setDragging(true); e.currentTarget.setPointerCapture(e.pointerId); }
      setSt((s) => ({ ...s, x: d.x + dx, y: d.y + dy }));
    },
    onPointerUp: () => { drag.current = null; setDragging(false); },
    onPointerCancel: () => { drag.current = null; setDragging(false); },
  };
  return {
    ...st, dragging, bind,
    moved: () => movedRef.current,
    step: (f: number) => zoomAt(f, 0, 0),
    reset: () => setSt({ z: 1, x: 0, y: 0 }),
  };
}

function InfoPanel({ open, onClose, d, edits, children, onFace, onPlaceChanged }: {
  open: boolean; onClose: () => void; d: MediaDetail; edits: EditInfo | null; children?: React.ReactNode;
  onFace: (f: Face) => void; onPlaceChanged?: () => void;
}) {
  const [place, setPlace] = useState<{ name: string; state: string; country: string; km: number; manual?: boolean } | null>(null);
  const [note, setNote] = useState(d.note ?? "");
  const [saved, setSaved] = useState(false);
  const [pickPlace, setPickPlace] = useState(false);
  useEffect(() => {
    setNote(d.note ?? ""); setPlace(null); setSaved(false);
    api<typeof place>(`/api/media/${d.id}/place`).then(setPlace).catch(() => {});
  }, [d.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const saveNote = () => {
    if (note === (d.note ?? "")) return;
    post(`/api/media/${d.id}/note`, { note }).then(() => { d.note = note; setSaved(true); }).catch(() => {});
  };
  const row = (k: string, v: string | number | null | undefined) =>
    v ? <div><div className="text-[11px] uppercase text-neutral-500">{k}</div><div className="break-words">{v}</div></div> : null;
  return (
    <aside className="pe-drawer relative z-20 text-sm" data-open={open ? "true" : undefined} aria-hidden={!open}>
      <div className="pe-drawer-scroll flex h-full flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-neutral-800 px-4 py-3">
          <span className="flex-1 font-semibold text-neutral-100">Info</span>
          <button className="pe-iconbtn" onClick={onClose} title="Close info (I)"><Icon name="x" className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {row("Taken", `${fmtTaken(d.taken)}${d.date_source && d.date_source !== "exif" ? `  (from ${d.date_source})` : ""}`)}
          {row("File", d.filename)}
          {row("Folder", d.path.slice(0, d.path.length - d.filename.length - 1))}
          {row("Size", `${d.width ?? "?"} × ${d.height ?? "?"} · ${fmtBytes(d.size)}`)}
          {row("Camera", [d.camera_make, d.camera_model].filter(Boolean).join(" "))}
          {row("Lens", d.lens)}
          {place && row("Place", [place.name, place.state, place.country].filter(Boolean).join(", ")
            + (place.manual ? "  (set by you)" : place.km > 25 ? ` (${Math.round(place.km)} km away)` : ""))}
          {row("Location", d.gps_lat != null && d.gps_lon != null ? `${d.gps_lat.toFixed(5)}, ${d.gps_lon.toFixed(5)}` : null)}
          <div>
            <button onClick={() => setPickPlace(true)} className="text-sky-400 hover:underline">
              {place ? "Change place…" : "Add place…"}</button>
            {pickPlace && <PlacePicker mediaIds={[d.id]} title="Place for this photo"
              onClose={() => setPickPlace(false)}
              onDone={() => { setPickPlace(false); onPlaceChanged?.(); }} />}
          </div>
          {d.faces.length > 0 && (
            <div>
              <div className="text-[11px] uppercase text-neutral-500">People</div>
              <div className="mt-1 flex flex-wrap gap-2">
                {d.faces.map((f) => (
                  <button key={f.id} onClick={() => onFace(f)} title={f.person ? `Open ${f.person}` : "Who is this?"}
                    className="flex w-14 flex-col items-center gap-0.5 text-[11px] text-neutral-300 hover:text-white">
                    <img src={chipUrl(f.id)} alt="" className="h-11 w-11 rounded-full object-cover ring-1 ring-neutral-700" />
                    <span className="w-full truncate text-center">{f.person ?? "?"}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <div className="flex text-[11px] uppercase text-neutral-500"><span className="flex-1">Description</span>{saved && <span className="normal-case text-emerald-400">saved</span>}</div>
            <textarea value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} onBlur={saveNote} rows={3}
              placeholder="Add a note… (searchable)" className="mt-1 w-full resize-y rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1 text-sm outline-none focus:border-sky-500" />
          </div>
          {edits?.edit_of && row("Edited copy of", edits.edit_of.filename)}
          {edits && edits.edited_copies.length > 0 && row("Edited copies", edits.edited_copies.map((c) => c.filename).join(", "))}
          {edits?.can_restore && row("Edited", "Saved over the original. Edit > Restore original brings it back.")}
          {d.same_content.length > 0 && row("Identical copies", `${d.same_content.length} other file${d.same_content.length > 1 ? "s" : ""}`)}
          {children}
        </div>
      </div>
    </aside>
  );
}

function FaceEditor({ face, onClose, onDone }: { face: Face; onClose: () => void; onDone: () => void }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [name, setName] = useState(face.person ?? "");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Person[]>("/api/people?include_hidden=true").then(setPeople).catch(() => {}); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); onDone(); } catch (e) { setErr(String(e)); }
  };
  const save = () => {
    const n = name.trim();
    if (!n) return;
    const existing = people.find((p) => p.name.toLowerCase() === n.toLowerCase());
    run(() => post("/api/faces/assign", existing ? { face_ids: [face.id], person_id: existing.id } : { face_ids: [face.id], name: n }));
  };

  return (
    <div className="absolute bottom-6 left-1/2 w-80 -translate-x-1/2 space-y-2 rounded-lg bg-neutral-900 p-3 text-sm shadow-xl">
      <div className="text-neutral-400">{face.person ? `Marked as ${face.person}${face.assigned_by === "auto" ? " (suggested)" : ""}` : "Who is this?"}</div>
      <div className="flex gap-2">
        <input autoFocus list="pe-people" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") onClose(); }}
          className="flex-1 rounded bg-neutral-800 px-2 py-1 outline-none focus:ring-1 focus:ring-sky-500" placeholder="Name" />
        <button className="rounded bg-sky-600 px-3 hover:bg-sky-500" onClick={save}>Save</button>
      </div>
      <datalist id="pe-people">{people.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      {face.person_id != null && (
        <button className="text-xs text-amber-400 hover:underline"
          onClick={() => run(() => post("/api/faces/reject", { face_ids: [face.id], person_id: face.person_id }))}>
          This is not {face.person}
        </button>
      )}
      {err && <div className="text-xs text-red-400">{err}</div>}
    </div>
  );
}

