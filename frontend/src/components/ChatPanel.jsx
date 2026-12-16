// Streaming chat UI with clickable timestamp citations.
import React, { useState, useRef, useEffect } from "react";
import { ArrowUp, Sparkles, Clock, Square, RotateCcw, Copy, Check, User, X } from "lucide-react";
import { streamChat } from "../services/api";
import { parseTimestampToSeconds } from "../utils/time";

const TIMESTAMP_RE = /(\[\d{1,2}:\d{2}(?::\d{2})?\])/g;
const IS_TIMESTAMP = /^\[\d{1,2}:\d{2}(?::\d{2})?\]$/;

const WELCOME = {
  role: "assistant",
  intro: true,
  content:
    "Video indexed! Ask me anything, request a summary, or ask **\"When do they talk about…?\"** and I'll answer with clickable timestamps.",
};

const STARTER_PROMPTS = [
  "Summarize the core ideas with timestamps",
  "List 3 key takeaways from this video",
  "What questions should I be able to answer after watching?",
];

// Inline formatting: **bold**, `code`, and [MM:SS] timestamp chips.
function Inline({ text, onSeek }) {
  return text.split(TIMESTAMP_RE).map((part, i) => {
    if (IS_TIMESTAMP.test(part)) {
      const secs = parseTimestampToSeconds(part);
      const label = part.replace(/[[\]]/g, "");
      return (
        <button
          key={i}
          onClick={() => onSeek(secs)}
          className="inline-flex items-center gap-1 mx-0.5 px-1.5 py-px rounded-md bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/30 hover:text-indigo-200 font-mono text-[11px] border border-indigo-500/30 align-baseline transition-colors"
          title={`Jump to ${label}`}
        >
          <Clock className="w-3 h-3" />
          {label}
        </button>
      );
    }
    return part.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, j) => {
      if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4)
        return <strong key={`${i}-${j}`} className="font-semibold text-white">{seg.slice(2, -2)}</strong>;
      if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2)
        return <code key={`${i}-${j}`} className="px-1 py-px rounded bg-zinc-800 text-[12px] font-mono text-zinc-200">{seg.slice(1, -1)}</code>;
      return <React.Fragment key={`${i}-${j}`}>{seg}</React.Fragment>;
    });
  });
}

// Lightweight block formatting: headings, bullet and numbered lists, paragraphs.
function MessageContent({ text, onSeek }) {
  const blocks = [];
  let list = null;

  text.split("\n").forEach((raw, idx) => {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const type = bullet ? "ul" : "ol";
      if (!list || list.type !== type) {
        list = { type, items: [], key: idx };
        blocks.push(list);
      }
      list.items.push(bullet ? bullet[1] : numbered[2]);
      return;
    }
    list = null;
    if (!line.trim()) return;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push({ type: heading ? "h" : "p", text: heading ? heading[1] : line, key: idx });
  });

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((b) => {
        if (b.type === "h")
          return <p key={b.key} className="font-semibold text-white pt-1"><Inline text={b.text} onSeek={onSeek} /></p>;
        if (b.type === "p") return <p key={b.key}><Inline text={b.text} onSeek={onSeek} /></p>;
        const ListTag = b.type;
        return (
          <ListTag key={b.key} className={`pl-5 space-y-1 ${b.type === "ul" ? "list-disc" : "list-decimal"} marker:text-zinc-500`}>
            {b.items.map((it, k) => (
              <li key={k}><Inline text={it} onSeek={onSeek} /></li>
            ))}
          </ListTag>
        );
      })}
    </div>
  );
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1 h-5" aria-label="Assistant is typing">
      <span className="typing-dot w-1.5 h-1.5 rounded-full bg-zinc-400" />
      <span className="typing-dot w-1.5 h-1.5 rounded-full bg-zinc-400" />
      <span className="typing-dot w-1.5 h-1.5 rounded-full bg-zinc-400" />
    </div>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard unavailable */
        }
      }}
      className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
      title={copied ? "Copied" : "Copy answer"}
      aria-label="Copy answer"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

export default function ChatPanel({ videoId, videoTitle, externalPrompt, onClearExternalPrompt, onSeek, onClose }) {
  const [messages, setMessages] = useState([WELCOME]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef(null);
  const textareaRef = useRef(null);
  const abortRef = useRef(null);
  const stickToBottom = useRef(true);

  // Auto-scroll only while the user is already near the bottom
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Grow the textarea with its content
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const sendQuestion = async (questionText, baseMessages = messages) => {
    const trimmed = questionText.trim();
    if (!trimmed || isStreaming || !videoId) return;

    const updatedHistory = [...baseMessages, { role: "user", content: trimmed }];
    setMessages([...updatedHistory, { role: "assistant", content: "" }]);
    setInput("");
    setIsStreaming(true);
    stickToBottom.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat({
        videoIds: [videoId],
        question: trimmed,
        history: updatedHistory.filter((m) => !m.intro).map(({ role, content }) => ({ role, content })),
        signal: controller.signal,
        onToken: (token) => {
          setMessages((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            copy[copy.length - 1] = { ...last, content: last.content + token };
            return copy;
          });
        },
      });
    } catch (err) {
      setMessages((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        copy[copy.length - 1] =
          err.name === "AbortError"
            ? { ...last, content: last.content || "Stopped before an answer was written.", stopped: true }
            : {
                role: "assistant",
                error: true,
                content: `Something went wrong: ${err.message}. Check that the FastAPI server is running.`,
              };
        return copy;
      });
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
      textareaRef.current?.focus();
    }
  };

  // Triggered when user clicks "Ask AI" inside the Mind Map
  useEffect(() => {
    if (externalPrompt) {
      sendQuestion(externalPrompt);
      onClearExternalPrompt();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt]);

  const resetChat = () => {
    abortRef.current?.abort();
    setMessages([WELCOME]);
    setInput("");
  };

  const lastUserQuestion = [...messages].reverse().find((m) => m.role === "user")?.content;
  const lastMsg = messages[messages.length - 1];
  const canRetry = !isStreaming && lastMsg?.error && lastUserQuestion;

  return (
    <div className="flex flex-col h-full bg-zinc-950 lg:border-l border-zinc-800">
      <div className="px-4 h-12 border-b border-zinc-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
          <span className="font-semibold text-sm text-white whitespace-nowrap">Ask the video</span>
          {videoTitle && !onClose && <span className="text-xs text-zinc-500 truncate hidden xl:inline">· {videoTitle}</span>}
        </div>
        <div className="flex items-center shrink-0">
        {messages.length > 1 && (
          <button
            onClick={resetChat}
            className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white px-2 py-1 rounded-md hover:bg-zinc-900 transition-colors"
            title="Start a new conversation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New chat
          </button>
        )}
        {onClose && (
          <button
            onClick={onClose}
            className="ml-1 p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900"
            title="Close chat (Esc)"
            aria-label="Close chat"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        </div>
      </div>

      {/* Chat Messages */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex-1 overflow-y-auto px-4 py-5 space-y-5"
        aria-live="polite"
      >
        {messages.map((msg, i) => {
          const isUser = msg.role === "user";
          const isPending = !isUser && !msg.content && isStreaming && i === messages.length - 1;
          return (
            <div key={i} className={`flex gap-2.5 animate-fade-in ${isUser ? "flex-row-reverse" : ""}`}>
              <div
                className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center ${
                  isUser ? "bg-zinc-800" : "bg-gradient-to-br from-indigo-500 to-fuchsia-500"
                }`}
              >
                {isUser ? <User className="w-3.5 h-3.5 text-zinc-300" /> : <Sparkles className="w-3.5 h-3.5 text-white" />}
              </div>
              <div className={`group min-w-0 max-w-[85%] ${isUser ? "items-end" : ""} flex flex-col`}>
                <div
                  className={`rounded-2xl px-3.5 py-2.5 ${
                    isUser
                      ? "bg-indigo-600 text-white text-sm rounded-tr-sm whitespace-pre-wrap"
                      : msg.error
                      ? "bg-red-950/40 border border-red-900 text-red-200 rounded-tl-sm"
                      : "bg-zinc-900 border border-zinc-800 text-zinc-200 rounded-tl-sm"
                  }`}
                >
                  {isUser ? msg.content : isPending ? <TypingDots /> : <MessageContent text={msg.content} onSeek={onSeek} />}
                </div>
                {!isUser && !msg.intro && !isPending && msg.content && !msg.error && (
                  <div className="mt-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <CopyButton text={msg.content} />
                    {msg.stopped && <span className="text-[11px] text-zinc-500">Stopped</span>}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {canRetry && (
          <div className="flex justify-center">
            <button
              onClick={() => sendQuestion(lastUserQuestion, messages.slice(0, -2))}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border border-zinc-700 text-zinc-300 hover:text-white hover:border-zinc-500"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Retry
            </button>
          </div>
        )}
      </div>

      {/* Quick Starter Chips */}
      {messages.length === 1 && (
        <div className="px-4 pb-3 flex flex-wrap gap-1.5">
          {STARTER_PROMPTS.map((p) => (
            <button
              key={p}
              onClick={() => sendQuestion(p)}
              className="text-xs px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:border-indigo-500/50 hover:bg-indigo-500/10 transition-colors text-left"
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="p-3 border-t border-zinc-800 shrink-0"
      >
        <div className="flex items-end gap-2 rounded-xl bg-zinc-900 border border-zinc-800 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 transition p-1.5 pl-3.5">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                sendQuestion(input);
              }
            }}
            placeholder="Ask anything, or “When do they discuss…?”"
            aria-label="Ask a question about the video"
            className="flex-1 resize-none bg-transparent py-1.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none max-h-40"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="p-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white transition-colors"
              title="Stop generating"
              aria-label="Stop generating"
            >
              <Square className="w-4 h-4 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white transition-colors"
              title="Send (Enter)"
              aria-label="Send"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[10px] text-zinc-600 text-center">
          Enter to send · Shift+Enter for a new line · Answers cite moments in the video
        </p>
      </form>
    </div>
  );
}
