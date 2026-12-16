// Smart chapter cards with video jump triggers.
import React, { useEffect, useRef } from "react";
import { Play, Bookmark } from "lucide-react";
import { formatTime } from "../utils/time";

export default function ChaptersTab({ chapters, currentTime, onSeek }) {
  const activeRef = useRef(null);
  const containerRef = useRef(null);

  const currentIdx = (chapters || []).reduce(
    (acc, ch, i) => (currentTime >= ch.start_seconds ? i : acc),
    -1
  );

  // Keep the playing chapter in view as the video advances
  useEffect(() => {
    const el = activeRef.current;
    const box = containerRef.current;
    if (!el || !box) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentIdx]);

  if (!chapters?.length) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-sm text-zinc-500">
        <Bookmark className="w-5 h-5" />
        No chapters were generated for this video.
      </div>
    );
  }

  return (
    <div ref={containerRef} className="p-4 overflow-y-auto h-full">
      <ol className="relative space-y-2">
        {chapters.map((ch, idx) => {
          const nextStart = chapters[idx + 1]?.start_seconds;
          const isCurrent = idx === currentIdx;
          const isDone = idx < currentIdx;
          const progress =
            isCurrent && nextStart
              ? Math.min(100, ((currentTime - ch.start_seconds) / (nextStart - ch.start_seconds)) * 100)
              : 0;

          return (
            <li key={idx} ref={isCurrent ? activeRef : null}>
              <button
                onClick={() => onSeek(ch.start_seconds)}
                className={`relative overflow-hidden w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 ${
                  isCurrent
                    ? "border-indigo-500/70 bg-indigo-950/30"
                    : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900"
                }`}
              >
                <span
                  className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold mt-px ${
                    isCurrent
                      ? "bg-indigo-500 text-white"
                      : isDone
                      ? "bg-zinc-800 text-zinc-400"
                      : "bg-zinc-800/60 text-zinc-500"
                  }`}
                >
                  {idx + 1}
                </span>
                <div className="flex-1 min-w-0 space-y-1">
                  <span className={`block font-semibold text-sm ${isDone ? "text-zinc-300" : "text-zinc-100"}`}>{ch.title}</span>
                  <p className="text-xs text-zinc-400 leading-relaxed">{ch.key_takeaway}</p>
                </div>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-mono ${
                    isCurrent ? "bg-indigo-500/20 text-indigo-200" : "bg-zinc-800 text-indigo-300"
                  }`}
                >
                  <Play className="w-3 h-3 fill-current" />
                  {ch.timestamp_label || formatTime(ch.start_seconds)}
                </span>
                {isCurrent && progress > 0 && (
                  <span className="absolute left-0 bottom-0 h-0.5 bg-indigo-400 transition-[width] duration-500" style={{ width: `${progress}%` }} />
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
