// Interactive mind map: a visual node graph ("Map") and a collapsible outline ("List").
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  MessageSquarePlus,
  ChevronRight,
  Network,
  ChevronsDownUp,
  ChevronsUpDown,
  ZoomIn,
  ZoomOut,
  Scan,
  Workflow,
  List,
} from "lucide-react";
import { formatTime } from "../utils/time";

const BRANCH_COLORS = ["#818cf8", "#34d399", "#fbbf24", "#fb7185", "#38bdf8", "#e879f9", "#a3e635", "#fb923c"];

// Which item in a time-sorted list is "now": the last one whose start has passed.
function activeIndex(items, currentTime) {
  let idx = -1;
  items.forEach((it, i) => {
    if (currentTime >= it.timestamp_seconds) idx = i;
  });
  return idx;
}

function TimeChip({ seconds, color, onSeek, active }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onSeek(seconds);
      }}
      className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-mono transition-colors hover:brightness-125"
      style={{ color, backgroundColor: `${color}1f`, boxShadow: active ? `0 0 0 1px ${color}80` : undefined }}
      title={`Jump to ${formatTime(seconds)}`}
    >
      <Play className="w-2.5 h-2.5 fill-current" />
      {formatTime(seconds)}
    </button>
  );
}

function AskButton({ onClick, label, className = "" }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`shrink-0 p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-700/70 transition-colors ${className}`}
      title={`Ask AI about ${label}`}
      aria-label={`Ask AI about ${label}`}
    >
      <MessageSquarePlus className="w-3.5 h-3.5" />
    </button>
  );
}

/* ------------------------------- Graph view ------------------------------- */

function GraphView({ mindmap, branches, collapsed, toggleBranch, currentTime, onSeek, onAskTopic, zoom, setZoom }) {
  const scrollRef = useRef(null);
  const contentRef = useRef(null);
  const pan = useRef(null);
  const [panning, setPanning] = useState(false);

  const activeBranch = activeIndex(branches, currentTime);

  // Ctrl/⌘ + wheel zooms (needs a non-passive listener)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(1.6, Math.max(0.4, +(z - e.deltaY * 0.0015).toFixed(2))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setZoom]);

  // Drag empty canvas to pan
  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest("button, .mm-node")) return;
    const el = scrollRef.current;
    pan.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    setPanning(true);
    el.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!pan.current) return;
    const el = scrollRef.current;
    el.scrollLeft = pan.current.left - (e.clientX - pan.current.x);
    el.scrollTop = pan.current.top - (e.clientY - pan.current.y);
  };
  const endPan = () => {
    pan.current = null;
    setPanning(false);
  };

  return (
    <div
      ref={scrollRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      className={`mm-canvas h-full overflow-auto select-none ${panning ? "cursor-grabbing" : "cursor-grab"}`}
      data-mm-scroll
    >
      <div className="w-max min-w-full min-h-full flex items-center">
        <div ref={contentRef} className="m-auto p-8 flex items-center" style={{ zoom }} data-mm-content>
          {/* Root */}
          <div className="mm-node relative w-[260px] shrink-0 rounded-2xl p-[1.5px] bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 shadow-2xl shadow-indigo-950/60 cursor-default">
            <div className="rounded-[15px] bg-zinc-950/95 p-4">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300 mb-1.5">
                <Network className="w-3.5 h-3.5" />
                Core thesis
              </div>
              <p className="text-base font-bold text-white leading-snug">{mindmap.root_label}</p>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed line-clamp-4" title={mindmap.root_summary}>
                {mindmap.root_summary}
              </p>
            </div>
          </div>

          {branches.length > 0 && (
            <ul className="mm-children">
              {branches.map((branch, bIdx) => {
                const color = BRANCH_COLORS[bIdx % BRANCH_COLORS.length];
                const isActive = bIdx === activeBranch;
                const isCollapsed = !!collapsed[branch.id];
                const leaves = [...(branch.children || [])].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds);
                const activeLeaf = isActive ? activeIndex(leaves, currentTime) : -1;

                return (
                  <li key={branch.id} className="mm-item" style={{ "--c": `${color}8c` }}>
                    {/* Branch node */}
                    <div
                      className="mm-node relative w-[250px] shrink-0 rounded-xl border bg-zinc-900/95 backdrop-blur pl-3.5 pr-2.5 py-2.5 transition-shadow animate-fade-in cursor-pointer hover:bg-zinc-900"
                      style={{
                        borderColor: isActive ? color : `${color}55`,
                        boxShadow: isActive ? `0 0 0 3px ${color}26, 0 10px 30px -10px ${color}66` : undefined,
                      }}
                      onClick={() => onSeek(branch.timestamp_seconds)}
                      title="Click to jump to this section"
                    >
                      <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full" style={{ backgroundColor: color }} />
                      <div className="flex items-start gap-2">
                        <p className="flex-1 text-sm font-semibold text-zinc-50 leading-snug">{branch.label}</p>
                        <AskButton label={branch.label} onClick={() => onAskTopic(`Explain "${branch.label}" in detail based on the video.`)} />
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed line-clamp-2" title={branch.summary}>
                        {branch.summary}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <TimeChip seconds={branch.timestamp_seconds} color={color} onSeek={onSeek} active={isActive} />
                        {isActive && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium" style={{ color }}>
                            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: color }} />
                            Now playing
                          </span>
                        )}
                        {leaves.length > 0 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleBranch(branch.id);
                            }}
                            aria-expanded={!isCollapsed}
                            className="inline-flex items-center gap-0.5 text-[11px] text-zinc-400 hover:text-white px-1.5 py-0.5 rounded-md hover:bg-zinc-800"
                            title={isCollapsed ? "Show topics" : "Hide topics"}
                          >
                            {isCollapsed ? `+${leaves.length}` : leaves.length}
                            <ChevronRight className={`w-3 h-3 transition-transform ${isCollapsed ? "" : "rotate-180"}`} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Leaves */}
                    {!isCollapsed && leaves.length > 0 && (
                      <ul className="mm-children">
                        {leaves.map((leaf, lIdx) => {
                          const leafActive = lIdx === activeLeaf;
                          return (
                            <li key={leaf.id} className="mm-item">
                              <div
                                className="mm-node group relative w-[230px] shrink-0 rounded-lg border bg-zinc-950/90 px-3 py-2 cursor-pointer transition-colors hover:bg-zinc-900 animate-fade-in"
                                style={{ borderColor: leafActive ? color : "#27272a" }}
                                onClick={() => onSeek(leaf.timestamp_seconds)}
                                title="Click to jump to this topic"
                              >
                                <div className="flex items-start gap-2">
                                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                                  <p className="flex-1 text-xs font-semibold text-zinc-100 leading-snug">{leaf.label}</p>
                                  <span className="text-[10px] font-mono text-zinc-500 mt-px">{formatTime(leaf.timestamp_seconds)}</span>
                                </div>
                                <p className="text-[11px] text-zinc-400 mt-1 pl-3.5 leading-relaxed line-clamp-2" title={leaf.summary}>
                                  {leaf.summary}
                                </p>
                                <AskButton
                                  label={leaf.label}
                                  className="absolute -right-2.5 -top-2.5 bg-zinc-800 border border-zinc-700 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                  onClick={() => onAskTopic(`What does the speaker say about ${leaf.label}?`)}
                                />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------- List view ------------------------------- */

function ListView({ mindmap, branches, collapsed, toggleBranch, currentTime, onSeek, onAskTopic }) {
  const activeBranch = activeIndex(branches, currentTime);
  return (
    <div className="p-4 sm:p-5 space-y-4 overflow-y-auto h-full">
      <div className="rounded-xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/60 via-zinc-900/60 to-fuchsia-950/30 p-4">
        <div className="flex items-center gap-2 text-indigo-300 text-[11px] font-semibold uppercase tracking-wider mb-1.5">
          <Network className="w-3.5 h-3.5" />
          Core thesis
        </div>
        <h2 className="text-lg font-bold text-white leading-snug">{mindmap.root_label}</h2>
        <p className="text-sm text-zinc-300 mt-1.5 leading-relaxed">{mindmap.root_summary}</p>
      </div>

      <div className="space-y-3">
        {branches.map((branch, bIdx) => {
          const color = BRANCH_COLORS[bIdx % BRANCH_COLORS.length];
          const isCollapsed = !!collapsed[branch.id];
          const isActive = bIdx === activeBranch;
          const leaves = [...(branch.children || [])].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds);
          const activeLeaf = isActive ? activeIndex(leaves, currentTime) : -1;

          return (
            <div
              key={branch.id}
              className="relative rounded-xl border bg-zinc-900/60 overflow-hidden transition-colors"
              style={{ borderColor: isActive ? color : "#27272a" }}
            >
              <span className="absolute left-0 inset-y-0 w-1" style={{ backgroundColor: color }} />
              <div className="p-3.5 pl-4 flex items-start justify-between gap-3">
                <button
                  onClick={() => toggleBranch(branch.id)}
                  aria-expanded={!isCollapsed}
                  className="flex items-start gap-2 text-left min-w-0 flex-1 group"
                >
                  <ChevronRight
                    className={`w-4 h-4 mt-0.5 shrink-0 text-zinc-500 group-hover:text-white transition-transform ${isCollapsed ? "" : "rotate-90"}`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-zinc-100 text-sm">{branch.label}</h3>
                      {isActive && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-px rounded-full" style={{ color, backgroundColor: `${color}1f` }}>
                          <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: color }} />
                          Now playing
                        </span>
                      )}
                      {isCollapsed && leaves.length > 0 && <span className="text-[10px] text-zinc-500">{leaves.length} topics</span>}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{branch.summary}</p>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <TimeChip seconds={branch.timestamp_seconds} color={color} onSeek={onSeek} active={isActive} />
                  <AskButton label={branch.label} onClick={() => onAskTopic(`Explain "${branch.label}" in detail based on the video.`)} />
                </div>
              </div>

              {!isCollapsed && leaves.length > 0 && (
                <div className="px-4 pb-3.5 pt-3 grid grid-cols-1 md:grid-cols-2 gap-2 border-t border-zinc-800/70">
                  {leaves.map((leaf, lIdx) => (
                    <button
                      key={leaf.id}
                      onClick={() => onSeek(leaf.timestamp_seconds)}
                      className="group text-left rounded-lg border bg-zinc-950/70 p-2.5 hover:bg-zinc-900 transition-colors"
                      style={{ borderColor: lIdx === activeLeaf ? color : "#27272a" }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold leading-snug" style={{ color }}>{leaf.label}</span>
                        <span className="text-[10px] font-mono text-zinc-500">{formatTime(leaf.timestamp_seconds)}</span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{leaf.summary}</p>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onAskTopic(`What does the speaker say about ${leaf.label}?`);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.stopPropagation();
                            onAskTopic(`What does the speaker say about ${leaf.label}?`);
                          }
                        }}
                        className="mt-2 inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 opacity-70 group-hover:opacity-100"
                      >
                        <MessageSquarePlus className="w-3 h-3" />
                        Ask AI
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------- Shell ---------------------------------- */

export default function MindMapCanvas({ mindmap, currentTime, onSeek, onAskTopic }) {
  const [collapsed, setCollapsed] = useState({});
  const [view, setView] = useState(() => localStorage.getItem("tm.mindmapView") || "map");
  const [zoom, setZoom] = useState(1);
  const wrapRef = useRef(null);

  useEffect(() => localStorage.setItem("tm.mindmapView", view), [view]);

  const branches = useMemo(
    () => [...(mindmap?.branches || [])].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds),
    [mindmap]
  );

  if (!mindmap) {
    return <div className="h-full flex items-center justify-center text-sm text-zinc-500">No mind map was generated for this video.</div>;
  }

  const allCollapsed = branches.length > 0 && branches.every((b) => collapsed[b.id]);
  const toggleBranch = (id) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  const setAll = (value) => setCollapsed(Object.fromEntries(branches.map((b) => [b.id, value])));

  const fitToScreen = () => {
    const box = wrapRef.current?.querySelector("[data-mm-scroll]");
    const content = wrapRef.current?.querySelector("[data-mm-content]");
    if (!box || !content) return;
    const w = content.offsetWidth;
    const h = content.offsetHeight;
    const next = Math.min(1.2, box.clientWidth / w, box.clientHeight / h);
    setZoom(Math.max(0.4, +next.toFixed(2)));
  };

  const shared = { mindmap, branches, collapsed, toggleBranch, currentTime, onSeek, onAskTopic };

  return (
    <div ref={wrapRef} className="relative h-full flex flex-col">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 shrink-0">
        <div className="inline-flex p-0.5 rounded-lg bg-zinc-900 border border-zinc-800" role="radiogroup" aria-label="Mind map view">
          {[
            { id: "map", label: "Map", icon: Workflow },
            { id: "list", label: "List", icon: List },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="radio"
              aria-checked={view === id}
              onClick={() => setView(id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                view === id ? "bg-zinc-700 text-white shadow" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setAll(!allCollapsed)}
            className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white px-2 py-1 rounded-md hover:bg-zinc-900"
            title={allCollapsed ? "Expand all branches" : "Collapse all branches"}
          >
            {allCollapsed ? <ChevronsUpDown className="w-3.5 h-3.5" /> : <ChevronsDownUp className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{allCollapsed ? "Expand all" : "Collapse all"}</span>
          </button>
          {view === "map" && (
            <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 ml-1">
              <button onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))} className="p-1.5 text-zinc-400 hover:text-white" title="Zoom out" aria-label="Zoom out">
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setZoom(1)} className="px-1 text-[11px] font-mono text-zinc-400 hover:text-white w-10" title="Reset zoom">
                {Math.round(zoom * 100)}%
              </button>
              <button onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))} className="p-1.5 text-zinc-400 hover:text-white" title="Zoom in" aria-label="Zoom in">
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button onClick={fitToScreen} className="p-1.5 text-zinc-400 hover:text-white border-l border-zinc-800" title="Fit to screen" aria-label="Fit to screen">
                <Scan className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0">
        {view === "map" ? <GraphView {...shared} zoom={zoom} setZoom={setZoom} /> : <ListView {...shared} />}
      </div>

      {view === "map" && (
        <p className="hidden md:block absolute bottom-3 left-3 pointer-events-none text-[10px] text-zinc-600">
          Drag to pan · Ctrl + scroll to zoom · Click a node to jump
        </p>
      )}
    </div>
  );
}
