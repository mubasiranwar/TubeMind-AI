// Searchable transcript synchronized with video playback.
import React, { useState, useMemo, useEffect, useRef } from "react";
import { Search, X, LocateFixed } from "lucide-react";
import { formatTime } from "../utils/time";

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function Highlight({ text, query }) {
  if (!query) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, "gi"));
  return parts.map((p, i) =>
    p.toLowerCase() === query.toLowerCase() ? (
      <mark key={i} className="bg-amber-400/30 text-amber-100 rounded px-0.5">{p}</mark>
    ) : (
      <React.Fragment key={i}>{p}</React.Fragment>
    )
  );
}

export default function TranscriptTab({ transcript, currentTime, onSeek }) {
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const listRef = useRef(null);
  const activeRef = useRef(null);
  const programmaticScroll = useRef(false);

  const q = query.trim();

  const filtered = useMemo(() => {
    if (!transcript) return [];
    const withIdx = transcript.map((seg, i) => ({ ...seg, _i: i }));
    if (!q) return withIdx;
    const lower = q.toLowerCase();
    return withIdx.filter((line) => line.text.toLowerCase().includes(lower));
  }, [transcript, q]);

  const activeIdx = useMemo(() => {
    if (!transcript) return -1;
    let idx = -1;
    transcript.forEach((seg, i) => {
      if (currentTime >= Math.floor(seg.start)) idx = i;
    });
    return idx;
  }, [transcript, currentTime]);

  // Follow playback: keep the spoken line centered (only when not searching)
  useEffect(() => {
    if (!follow || q || !activeRef.current) return;
    programmaticScroll.current = true;
    activeRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = setTimeout(() => (programmaticScroll.current = false), 600);
    return () => clearTimeout(t);
  }, [activeIdx, follow, q]);

  if (!transcript?.length) {
    return <div className="h-full flex items-center justify-center text-sm text-zinc-500">No transcript available.</div>;
  }

  return (
    <div className="flex flex-col h-full relative">
      <div className="p-3 border-b border-zinc-800 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            placeholder="Search the transcript…"
            aria-label="Search transcript"
            className="w-full pl-9 pr-20 py-2 text-xs rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition"
          />
          {q && (
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <span className="text-[10px] text-zinc-500 tabular-nums">{filtered.length} match{filtered.length === 1 ? "" : "es"}</span>
              <button onClick={() => setQuery("")} className="p-0.5 rounded text-zinc-500 hover:text-zinc-200" aria-label="Clear search">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        onWheel={() => follow && setFollow(false)}
        onTouchMove={() => follow && setFollow(false)}
        className="flex-1 overflow-y-auto p-2 space-y-0.5"
      >
        {filtered.length === 0 && (
          <p className="text-center text-xs text-zinc-500 py-10">No lines mention “{q}”.</p>
        )}
        {filtered.map((seg) => {
          const isActive = seg._i === activeIdx;
          return (
            <button
              key={seg._i}
              ref={isActive ? activeRef : null}
              onClick={() => onSeek(Math.floor(seg.start))}
              className={`w-full text-left flex items-start gap-3 px-2.5 py-2 rounded-lg text-[13px] transition-colors border-l-2 ${
                isActive
                  ? "bg-indigo-500/15 text-white border-indigo-400"
                  : "hover:bg-zinc-900 text-zinc-400 hover:text-zinc-200 border-transparent"
              }`}
            >
              <span className={`font-mono text-[11px] shrink-0 mt-0.5 tabular-nums ${isActive ? "text-indigo-300" : "text-zinc-500"}`}>
                {formatTime(seg.start)}
              </span>
              <span className="leading-relaxed">
                <Highlight text={seg.text} query={q} />
              </span>
            </button>
          );
        })}
      </div>

      {!follow && !q && (
        <button
          onClick={() => setFollow(true)}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium shadow-lg shadow-black/40 animate-fade-in"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          Follow playback
        </button>
      )}
    </div>
  );
}
