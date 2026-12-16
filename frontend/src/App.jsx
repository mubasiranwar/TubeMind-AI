// Split-screen studio workspace layout.
import React, { useEffect, useRef, useState } from "react";
import {
  Youtube,
  Network,
  Bookmark,
  FileText,
  Loader2,
  Sparkles,
  X,
  AlertCircle,
  ExternalLink,
  MessageSquare,
  ArrowRight,
  CheckCircle2,
  Circle,
  Zap,
  Maximize2,
  Minimize2,
  GripHorizontal,
  MonitorPlay,
} from "lucide-react";
import { ingestVideo } from "./services/api";
import { useYouTubePlayer } from "./hooks/useYouTubePlayer";
import { formatTime } from "./utils/time";
import MindMapCanvas from "./components/MindMapCanvas";
import ChaptersTab from "./components/ChaptersTab";
import TranscriptTab from "./components/TranscriptTab";
import ChatPanel from "./components/ChatPanel";

const EXAMPLE_URL = "https://www.youtube.com/watch?v=aircAruvnKk";

const LOADING_STEPS = [
  "Fetching transcript",
  "Embedding & indexing segments",
  "Generating mind map",
  "Writing smart chapters",
];

const FEATURES = [
  { icon: Network, title: "Mind map", text: "See the video's structure at a glance, with every node linked to its moment." },
  { icon: Bookmark, title: "Smart chapters", text: "Key takeaways per section, one click to jump there." },
  { icon: FileText, title: "Synced transcript", text: "Searchable and highlighted as the video plays." },
  { icon: MessageSquare, title: "Grounded chat", text: "Ask questions and get answers with clickable timestamps." },
];

function looksLikeYouTube(value) {
  const v = value.trim();
  return /^[\w-]{11}$/.test(v) || /(youtube\.com|youtu\.be)\//i.test(v);
}

function LoadingState() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStep((s) => Math.min(s + 1, LOADING_STEPS.length - 1)), 4000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 animate-fade-in">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 flex items-center justify-center">
            <Loader2 className="w-5 h-5 text-indigo-400 animate-spin" />
          </div>
          <div>
            <p className="font-semibold text-sm text-white">Analyzing video</p>
            <p className="text-xs text-zinc-500">First-time analysis usually takes 1–2 minutes.</p>
          </div>
        </div>
        <ol className="space-y-2.5">
          {LOADING_STEPS.map((label, i) => (
            <li key={label} className="flex items-center gap-2.5 text-sm">
              {i < step ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : i === step ? (
                <Loader2 className="w-4 h-4 text-indigo-400 animate-spin shrink-0" />
              ) : (
                <Circle className="w-4 h-4 text-zinc-700 shrink-0" />
              )}
              <span className={i <= step ? "text-zinc-200" : "text-zinc-500"}>{label}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function EmptyState({ onTryExample }) {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-6 py-16 text-center animate-fade-in">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 text-indigo-300 text-xs font-medium mb-5">
          <Zap className="w-3.5 h-3.5" />
          AI video knowledge studio
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white text-balance">
          Turn any YouTube video into an{" "}
          <span className="bg-gradient-to-r from-indigo-400 to-fuchsia-400 bg-clip-text text-transparent">
            interactive study space
          </span>
        </h1>
        <p className="mt-4 text-sm sm:text-base text-zinc-400 max-w-xl mx-auto">
          Paste a YouTube link above and press <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs">Enter</kbd>.
          You'll get a mind map, chapters, a synced transcript and a chat that cites the exact moment in the video.
        </p>
        <button
          onClick={onTryExample}
          className="mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-100 text-zinc-900 text-sm font-medium hover:bg-white transition-colors"
        >
          Try an example video
          <ArrowRight className="w-4 h-4" />
        </button>

        <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/15 flex items-center justify-center mb-3">
                <Icon className="w-4 h-4 text-indigo-400" />
              </div>
              <p className="font-semibold text-sm text-zinc-100">{title}</p>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [urlInput, setUrlInput] = useState("");
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("mindmap");
  const [externalPrompt, setExternalPrompt] = useState("");
  const inputRef = useRef(null);
  const tabRefs = useRef([]);

  // Resizable split between the video and the tab panel
  const [videoHeight, setVideoHeight] = useState(() => {
    const saved = Number(localStorage.getItem("tm.videoHeight"));
    return saved > 0 ? saved : Math.round(Math.min(360, window.innerHeight * 0.42));
  });
  // Full-page focus mode: the panel covers the page, video becomes a mini player, chat a drawer
  const [focusMode, setFocusMode] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [miniVideo, setMiniVideo] = useState(true);
  const [dragging, setDragging] = useState(false);

  const clampHeight = (h) => Math.round(Math.max(120, Math.min(h, window.innerHeight * 0.7)));

  useEffect(() => localStorage.setItem("tm.videoHeight", String(videoHeight)), [videoHeight]);

  const toggleFocus = () => {
    setFocusMode((f) => !f);
    setChatOpen(false);
  };

  const startResize = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = videoHeight;
    setDragging(true);
    const onMove = (ev) => setVideoHeight(clampHeight(startH + ev.clientY - startY));
    const onUp = () => {
      setDragging(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const onHandleKeyDown = (e) => {
    if (e.key === "ArrowUp") setVideoHeight((h) => clampHeight(h - 24));
    else if (e.key === "ArrowDown") setVideoHeight((h) => clampHeight(h + 24));
    else return;
    e.preventDefault();
  };

  const { containerId, currentTime, seekTo } = useYouTubePlayer(workspace?.video_id);

  const loadVideo = async (url) => {
    const value = url.trim();
    if (!value || loading) return;
    if (!looksLikeYouTube(value)) {
      setError("That doesn't look like a YouTube link. Paste a youtube.com or youtu.be URL, or an 11-character video ID.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await ingestVideo(value);
      setWorkspace(data);
      setActiveTab("mindmap");
    } catch (err) {
      const msg = err.message === "Failed to fetch"
        ? "Can't reach the TubeMind server. Make sure the backend is running on 127.0.0.1:8000."
        : err.message;
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    loadVideo(urlInput);
  };

  const tryExample = () => {
    setUrlInput(EXAMPLE_URL);
    loadVideo(EXAMPLE_URL);
  };

  // Keyboard: "/" focuses the URL box, "F" toggles focus mode, Esc closes chat / exits focus
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && focusMode) {
        if (chatOpen) setChatOpen(false);
        else setFocusMode(false);
        return;
      }
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "/" && !focusMode) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if ((e.key === "f" || e.key === "F") && workspace) {
        e.preventDefault();
        toggleFocus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusMode, chatOpen, workspace]);

  const tabs = [
    { id: "mindmap", label: "Mind Map", icon: Network, count: workspace?.mindmap?.branches?.length },
    { id: "chapters", label: "Chapters", icon: Bookmark, count: workspace?.chapters?.length },
    { id: "transcript", label: "Transcript", icon: FileText, count: workspace?.raw_transcript?.length },
  ];

  const onTabKeyDown = (e, idx) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = (idx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    setActiveTab(tabs[next].id);
    tabRefs.current[next]?.focus();
  };

  const isCached = workspace?.status === "cached";

  return (
    <div className="flex flex-col h-screen bg-zinc-950 text-zinc-100 font-sans">
      {/* Top Bar */}
      <header className="h-14 px-3 sm:px-4 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-zinc-950/90 backdrop-blur">
        <button
          onClick={() => !loading && setWorkspace(null)}
          className="flex items-center gap-2 font-bold text-base tracking-tight shrink-0"
          title="Home"
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <span className="hidden sm:inline">TubeMind AI</span>
        </button>

        <form onSubmit={handleSubmit} className="flex-1 max-w-2xl flex items-center gap-2">
          <div className="relative flex-1 group">
            <Youtube className="w-4 h-4 text-red-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (error) setError("");
              }}
              placeholder="Paste a YouTube URL…"
              aria-label="YouTube video URL"
              disabled={loading}
              className="w-full pl-9 pr-16 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 transition"
            />
            {urlInput ? (
              <button
                type="button"
                onClick={() => {
                  setUrlInput("");
                  inputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-zinc-500 hover:text-zinc-200"
                aria-label="Clear URL"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden sm:block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 rounded border border-zinc-700 text-[10px] text-zinc-500 font-mono">
                /
              </kbd>
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !urlInput.trim()}
            className="px-3 sm:px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium flex items-center gap-2 shrink-0 transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span className="hidden sm:inline">{loading ? "Analyzing…" : "Analyze"}</span>
          </button>
        </form>

        <div className="hidden md:flex items-center gap-1.5 text-xs text-zinc-400 shrink-0">
          <span
            className={`w-2 h-2 rounded-full ${
              loading ? "bg-amber-400 animate-pulse" : workspace ? "bg-emerald-400" : "bg-zinc-600"
            }`}
          />
          {loading ? "Indexing" : workspace ? (isCached ? "Loaded from cache" : "Indexed") : "Ready"}
        </div>
      </header>

      {error && (
        <div role="alert" className="bg-red-950/50 border-b border-red-900 px-4 py-2.5 text-sm text-red-200 flex items-center gap-2 animate-fade-in">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError("")} className="p-1 rounded text-red-300 hover:text-white" aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main */}
      {loading && !workspace ? (
        <LoadingState />
      ) : !workspace ? (
        <EmptyState onTryExample={tryExample} />
      ) : (
        <div className="relative flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {loading && (
            <div className="absolute inset-x-0 top-0 h-0.5 z-20 overflow-hidden bg-indigo-950">
              <div className="h-full w-1/3 bg-indigo-400 animate-pulse" />
            </div>
          )}

          {/* Left Pane: Video Player + Visual Knowledge Tabs */}
          <div
            className={
              focusMode
                ? `fixed inset-0 z-40 bg-zinc-950 flex flex-col animate-fade-in transition-[padding] duration-300 ${chatOpen ? "sm:pr-[420px]" : ""}`
                : "lg:col-span-7 flex flex-col lg:h-full lg:overflow-hidden min-h-[80vh] lg:min-h-0"
            }
          >
            <div
              className={
                focusMode
                  ? `fixed z-[45] bottom-4 bg-black rounded-xl overflow-hidden shadow-2xl shadow-black ring-1 ring-zinc-700 transition-all duration-300 ${
                      chatOpen ? "right-4 sm:right-[436px]" : "right-4"
                    } ${miniVideo ? "" : "translate-y-[140%] opacity-0 pointer-events-none"}`
                  : `bg-black w-full shrink-0 flex justify-center overflow-hidden ${dragging ? "" : "transition-[height] duration-300 ease-out"}`
              }
              style={focusMode ? { width: 320, height: 180 } : { height: videoHeight }}
            >
              <div className="h-full max-w-full" style={{ aspectRatio: "16 / 9" }}>
                <div id={containerId} className="w-full h-full" />
              </div>
            </div>

            {/* Drag handle: resize video vs. panel */}
            {!focusMode && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize video. Use arrow keys, or double-click to reset."
                aria-valuenow={videoHeight}
                tabIndex={0}
                onPointerDown={startResize}
                onKeyDown={onHandleKeyDown}
                onDoubleClick={() => setVideoHeight(clampHeight(Math.min(360, window.innerHeight * 0.42)))}
                className={`group h-2.5 shrink-0 flex items-center justify-center cursor-row-resize touch-none border-y transition-colors ${
                  dragging ? "bg-indigo-500/20 border-indigo-500/50" : "bg-zinc-950 border-zinc-800 hover:bg-zinc-900"
                }`}
                title="Drag to resize · double-click to reset"
              >
                <GripHorizontal className={`w-4 h-4 ${dragging ? "text-indigo-300" : "text-zinc-600 group-hover:text-zinc-300"}`} />
              </div>
            )}

            {/* Blocks the iframe from eating pointer events mid-drag */}
            {dragging && <div className="fixed inset-0 z-50 cursor-row-resize" />}

            {/* Video meta */}
            <div className="px-4 py-2.5 flex items-center justify-between gap-3 border-b border-zinc-800 shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-100 truncate" title={workspace.title}>
                  {workspace.title || "Untitled video"}
                </h2>
                <p className="text-[11px] text-zinc-500 font-mono">Now at {formatTime(currentTime)}</p>
              </div>
              <a
                href={`https://www.youtube.com/watch?v=${workspace.video_id}&t=${currentTime}s`}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white"
              >
                YouTube <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {/* Tab Switcher */}
            <div className="flex items-center border-b border-zinc-800 shrink-0 pr-2">
            <div role="tablist" aria-label="Video views" className="flex-1 min-w-0 flex items-center gap-1 px-3 overflow-x-auto overflow-y-hidden">
              {tabs.map(({ id, label, icon: Icon, count }, idx) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    ref={(el) => (tabRefs.current[idx] = el)}
                    role="tab"
                    id={`tab-${id}`}
                    aria-selected={selected}
                    aria-controls={`panel-${id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveTab(id)}
                    onKeyDown={(e) => onTabKeyDown(e, idx)}
                    className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 -mb-px whitespace-nowrap transition-colors ${
                      selected
                        ? "border-indigo-500 text-white"
                        : "border-transparent text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${selected ? "text-indigo-400" : ""}`} />
                    {label}
                    {count > 0 && (
                      <span className={`px-1.5 rounded-full text-[10px] ${selected ? "bg-indigo-500/20 text-indigo-300" : "bg-zinc-800 text-zinc-500"}`}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
              <div className="shrink-0 flex items-center gap-1">
                {focusMode && (
                  <>
                    <button
                      onClick={() => setMiniVideo((v) => !v)}
                      aria-pressed={miniVideo}
                      className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs transition-colors ${
                        miniVideo ? "text-white bg-zinc-800" : "text-zinc-400 hover:text-white hover:bg-zinc-900"
                      }`}
                      title={miniVideo ? "Hide the mini player" : "Show the mini player"}
                    >
                      <MonitorPlay className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Video</span>
                    </button>
                    <button
                      onClick={() => setChatOpen((c) => !c)}
                      aria-pressed={chatOpen}
                      className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs transition-colors ${
                        chatOpen ? "text-white bg-indigo-600" : "text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800"
                      }`}
                      title="Ask the video"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Ask AI</span>
                    </button>
                  </>
                )}
                <button
                  onClick={toggleFocus}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    focusMode
                      ? "text-zinc-300 hover:text-white hover:bg-zinc-900"
                      : "text-indigo-200 bg-indigo-500/15 hover:bg-indigo-500/25 ring-1 ring-indigo-500/30"
                  }`}
                  title={focusMode ? "Exit full page (Esc)" : "Expand to full page (F)"}
                >
                  {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{focusMode ? "Exit" : "Expand"}</span>
                  <kbd className="hidden md:inline px-1 rounded border border-zinc-700 text-[10px] font-mono text-zinc-500">
                    {focusMode ? "Esc" : "F"}
                  </kbd>
                </button>
              </div>
            </div>

            {/* Active Tab Content */}
            <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`} className="flex-1 min-h-0 overflow-hidden">
              {activeTab === "mindmap" && (
                <MindMapCanvas
                  mindmap={workspace.mindmap}
                  currentTime={currentTime}
                  onSeek={seekTo}
                  onAskTopic={(prompt) => {
                    setExternalPrompt(prompt);
                    if (focusMode) setChatOpen(true);
                  }}
                />
              )}
              {activeTab === "chapters" && (
                <ChaptersTab chapters={workspace.chapters} currentTime={currentTime} onSeek={seekTo} />
              )}
              {activeTab === "transcript" && (
                <TranscriptTab transcript={workspace.raw_transcript} currentTime={currentTime} onSeek={seekTo} />
              )}
            </div>
          </div>

          {/* Right Pane: Streaming RAG Chat */}
          <div
            className={
              focusMode
                ? `fixed z-50 inset-y-0 right-0 w-full sm:w-[420px] shadow-2xl shadow-black transition-transform duration-300 ease-out ${
                    chatOpen ? "translate-x-0" : "translate-x-full"
                  }`
                : "lg:col-span-5 lg:h-full h-[80vh] overflow-hidden border-t lg:border-t-0 border-zinc-800"
            }
            aria-hidden={focusMode && !chatOpen}
          >
            <ChatPanel
              onClose={focusMode ? () => setChatOpen(false) : undefined}
              key={workspace.video_id}
              videoId={workspace.video_id}
              videoTitle={workspace.title}
              externalPrompt={externalPrompt}
              onClearExternalPrompt={() => setExternalPrompt("")}
              onSeek={seekTo}
            />
          </div>
        </div>
      )}
    </div>
  );
}
